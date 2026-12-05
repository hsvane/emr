/**
 * Settings (spec §11.4): registry-driven list, validated writes, masked secrets encrypted at
 * rest, redacted audit entries, the read cache and the `perf.*` snapshot (§17.5).
 */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { RuntimeKeysSchema } from '@mjolnir/config';
import { importLegacySettings } from '@mjolnir/db';
import { settings as settingsTable } from '@mjolnir/db/schema/tenant';
import { RUNTIME_SETTINGS } from '@mjolnir/schemas';

import { startTestApp, type TestApp } from './support/app.js';
import { asOwner, call, inviteAndAccept, login, stepUp, type Agent } from './support/auth.js';
import { refreshPerfThresholds } from '../src/lib/perf-settings.js';
import { perf } from '../src/lib/perf.js';
import { refreshPlatformConfig } from '../src/lib/platform-config.js';
import { SECRET_MASK } from '../src/lib/settings.js';

interface SettingView {
  key: string;
  scope: 'platform' | 'tenant';
  secret: boolean;
  readonly: boolean;
  isDefault: boolean;
  canWrite: boolean;
  value: unknown;
  defaultValue: unknown;
  updatedBy: string | null;
}

async function listSettings(t: TestApp, agent: Agent): Promise<SettingView[]> {
  const res = await call(t, agent, { url: '/v1/settings' });
  expect(res.statusCode).toBe(200);
  return res.json() as SettingView[];
}

async function put(t: TestApp, agent: Agent, key: string, value: unknown) {
  return call(t, agent, { method: 'PUT', url: `/v1/settings/${key}`, payload: { value } });
}

describe('settings', () => {
  let t: TestApp;
  let owner: Agent;
  let acmeOwner: Agent;
  beforeAll(async () => {
    t = await startTestApp({
      config: { TENANCY_MODE: 'multi', TENANCY_RESOLUTION: 'path' },
      tenants: [{ slug: 'acme' }],
    });
    owner = await asOwner(t, 'admin');
    acmeOwner = await asOwner(t, 'acme');
    // The seeded owner holds tenant permissions only; platform keys need `platform_admin`.
    const me = (await call(t, owner, { url: '/auth/me' })).json() as { user: { id: string } };
    const granted = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/users/${me.user.id}`,
      payload: { roles: ['owner', 'platform_admin'] },
    });
    if (granted.statusCode !== 200) throw new Error(`grant failed: ${granted.body}`);
    owner = await asOwner(t, 'admin');
  }, 180_000);
  afterAll(async () => {
    await t.close();
  });

  it('lists every registry key with defaults, and the platform scope only in the system tenant', async () => {
    const system = await listSettings(t, owner);
    const acme = await listSettings(t, acmeOwner);
    expect(system.some((s) => s.scope === 'platform')).toBe(true);
    expect(acme.some((s) => s.scope === 'platform')).toBe(false);
    const name = acme.find((s) => s.key === 'general.name');
    expect(name).toMatchObject({
      isDefault: true,
      value: 'Cleft Care EMR',
      canWrite: true,
      readonly: false,
    });
    const verified = acme.find((s) => s.key === 'email.smtp.verified_at');
    expect(verified).toMatchObject({ readonly: true, canWrite: false });
  });

  it('validates writes against the declared schema with a 422 problem', async () => {
    const res = await put(t, acmeOwner, 'general.name', '');
    expect(res.statusCode).toBe(422);
    const body = res.json() as { code: string; errors: { path: string; code: string }[] };
    expect(body.code).toBe('validation_failed');
    expect(body.errors[0]?.path).toBe('/body/value');
    expect((await put(t, acmeOwner, 'security.mfa_policy', 'sometimes')).statusCode).toBe(422);
    expect((await put(t, acmeOwner, 'no.such.key', 1)).statusCode).toBe(404);
    expect((await put(t, acmeOwner, 'email.smtp.verified_at', null)).statusCode).toBe(400);
  });

  it('writes a value, reads it back through ctx.settings and audits it', async () => {
    const res = await put(t, acmeOwner, 'general.name', 'Acme Inc');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ key: 'general.name', value: 'Acme Inc', isDefault: false });
    const again = await put(t, acmeOwner, 'general.name', 'Acme Corp');
    expect(again.statusCode).toBe(200);
    expect((await listSettings(t, acmeOwner)).find((s) => s.key === 'general.name')?.value).toBe(
      'Acme Corp',
    );
    // The system tenant is untouched.
    expect((await listSettings(t, owner)).find((s) => s.key === 'general.name')?.value).toBe(
      'Cleft Care EMR',
    );
    const audit = await call(t, acmeOwner, { url: '/v1/audit?action=settings.update' });
    const items = (
      audit.json() as { items: { entityId: string; before: unknown; after: unknown }[] }
    ).items;
    expect(items[0]).toMatchObject({
      entityId: 'general.name',
      before: { value: 'Acme Inc' },
      after: { value: 'Acme Corp' },
    });
  });

  it('clears a nullable setting back to its default (the value column is NOT NULL)', async () => {
    const stepped = await stepUp(t, await asOwner(t, 'acme'), t.owners.acme?.password ?? '');
    expect((await put(t, stepped, 'email.smtp.from_name', 'Clinic desk')).statusCode).toBe(200);
    const cleared = await put(t, stepped, 'email.smtp.from_name', null);
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json()).toMatchObject({ value: null, isDefault: true });
    // Clearing a key that was never stored is a no-op, not an error.
    expect((await put(t, stepped, 'email.smtp.from_name', null)).statusCode).toBe(200);
    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    if (!tenant) throw new Error('acme missing');
    const db = await t.data.tenants.routerFor(tenant);
    const row = await db.read
      .select({ key: settingsTable.key })
      .from(settingsTable)
      .where(eq(settingsTable.key, 'email.smtp.from_name'));
    expect(row).toHaveLength(0);
  });

  it('encrypts secrets at rest, masks them in responses and redacts them in the audit log', async () => {
    // Re-authentication rotates the session cookie, so a dedicated login is stepped up here.
    const stepped = await stepUp(t, await asOwner(t, 'acme'), t.owners.acme?.password ?? '');
    const res = await put(t, stepped, 'email.smtp.password', 'hunter2');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ secret: true, value: SECRET_MASK });
    expect(JSON.stringify(res.json())).not.toContain('hunter2');

    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    if (!tenant) throw new Error('acme missing');
    const db = await t.data.tenants.routerFor(tenant);
    const [row] = await db.read
      .select({ value: settingsTable.value })
      .from(settingsTable)
      .where(eq(settingsTable.key, 'email.smtp.password'));
    const stored = row?.value as { $encrypted?: string };
    expect(stored.$encrypted).toMatch(/^v1\./);
    expect(JSON.stringify(row)).not.toContain('hunter2');

    const audit = await call(t, stepped, {
      url: '/v1/audit?entityType=setting&entityId=email.smtp.password',
    });
    const items = (audit.json() as { items: { before: unknown; after: unknown }[] }).items;
    expect(items[0]).toMatchObject({
      before: { value: '[redacted]' },
      after: { value: '[redacted]' },
    });
    expect(JSON.stringify(items)).not.toContain('hunter2');
    expect(t.logs.raw.join('\n')).not.toContain('hunter2');
  });

  it('needs step-up for SMTP and storage keys, and the key permission for every write', async () => {
    // A plain login is not a step-up: SMTP and storage keys need a recent re-authentication.
    const cold = await asOwner(t, 'acme');
    const denied = await put(t, cold, 'files.max_upload_mb', 5);
    expect(denied.statusCode).toBe(403);
    expect((denied.json() as { code: string }).code).toBe('step_up_required');
    const stepped = await stepUp(t, cold, t.owners.acme?.password ?? '');
    expect((await put(t, stepped, 'files.max_upload_mb', 5)).statusCode).toBe(200);

    // `email.smtp.host` is also SSRF-checked (spec §14.5): private/loopback/link-local targets
    // are rejected even though the value passes the plain schema check.
    for (const host of ['127.0.0.1', '169.254.169.254', '10.0.0.5', '::1', 'localhost']) {
      const blocked = await put(t, stepped, 'email.smtp.host', host);
      expect(blocked.statusCode).toBe(422);
      const body = blocked.json() as { errors: { path: string; code: string }[] };
      expect(body.errors[0]).toMatchObject({ path: '/body/value', code: 'blocked_host' });
    }
    const publicHost = await put(t, stepped, 'email.smtp.host', 'smtp.example.com');
    expect(publicHost.statusCode).toBe(200);
    expect(publicHost.json()).toMatchObject({ key: 'email.smtp.host', value: 'smtp.example.com' });

    // Viewers hold `settings.read` but not `settings.write`: they see values and cannot write.
    const viewer = await inviteAndAccept(t, stepped, {
      email: 'viewer-settings@example.test',
      roleKey: 'viewer',
    });
    const viewerAgent = await login(t, viewer, 'acme');
    const name = (await listSettings(t, viewerAgent)).find((s) => s.key === 'general.name');
    expect(name?.canWrite).toBe(false);
    const forbidden = await put(t, viewerAgent, 'general.name', 'Nope');
    expect(forbidden.statusCode).toBe(403);
    expect((forbidden.json() as { code: string }).code).toBe('forbidden');
  });

  it('refuses platform keys outside the system tenant and applies perf.* to the snapshot', async () => {
    expect((await put(t, acmeOwner, 'perf.slow_query_ms', 10)).statusCode).toBe(404);
    const res = await put(t, owner, 'perf.slow_query_ms', 10);
    expect(res.statusCode).toBe(200);
    await refreshPerfThresholds(t.data.system.read);
    expect(perf.thresholds().slow_query_ms).toBe(10);
    await put(t, owner, 'perf.slow_query_ms', 500);
    await refreshPerfThresholds(t.data.system.read);
    expect(perf.thresholds().slow_query_ms).toBe(500);
  });

  it('applies a lowered perf.slow_request_ms to the next request without a restart', async () => {
    // The settings service emits `platform:settings`; `startPerfRefresh` refreshes on it.
    expect((await put(t, owner, 'perf.slow_request_ms', 1)).statusCode).toBe(200);
    await waitFor(() => perf.thresholds().slow_request_ms === 1);
    const before = slowRequestLines().length;
    expect((await call(t, owner, { url: '/auth/me' })).statusCode).toBe(200);
    expect(slowRequestLines().length).toBeGreaterThan(before);

    expect((await put(t, owner, 'perf.slow_request_ms', 60_000)).statusCode).toBe(200);
    await waitFor(() => perf.thresholds().slow_request_ms === 60_000);
    const after = slowRequestLines().length;
    expect((await call(t, owner, { url: '/auth/me' })).statusCode).toBe(200);
    expect(slowRequestLines().length).toBe(after);
  });

  function slowRequestLines() {
    return t.logs.lines.filter((line) => line.event === 'http.slow_request');
  }

  describe('platform configuration moved out of mjolnir.config (spec §5.3)', () => {
    it('keeps the registry defaults equal to the old config defaults', () => {
      const props = RuntimeKeysSchema.properties as Record<string, { default: unknown }>;
      for (const spec of RUNTIME_SETTINGS) {
        expect(spec.default, spec.envKey).toEqual(props[spec.envKey]?.default);
      }
    });

    it('serves a platform setting on config.<KEY> as soon as it is saved, without a restart', async () => {
      const admin = await stepUp(t, owner, t.owner.password);
      expect(t.config.SMTP_FROM_NAME).toBe('Cleft Care EMR');
      const saved = await put(t, admin, 'platform.smtp.from_name', 'Ops desk');
      expect(saved.statusCode).toBe(200);
      expect(t.config.SMTP_FROM_NAME).toBe('Ops desk');
      // Tenants never see nor write platform keys.
      expect((await put(t, acmeOwner, 'platform.smtp.from_name', 'x')).statusCode).toBe(404);
      const reset = await put(t, admin, 'platform.smtp.from_name', 'Cleft Care EMR');
      expect(reset.statusCode).toBe(200);
    });

    it('asks for a step-up before changing a platform credential', async () => {
      // A fresh session: the previous test's step-up rotated `owner`'s.
      const fresh = await asOwner(t, 'admin');
      const res = await put(t, fresh, 'platform.ai.api_key', 'sk-test');
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe('step_up_required');
    });

    it('imports an old mjolnir.config once: defaults skipped, panel values kept, secrets encrypted', async () => {
      const db = t.data.system.primary;
      await db.delete(settingsTable).where(eq(settingsTable.key, 'platform.meta.app_secret'));
      await db.delete(settingsTable).where(eq(settingsTable.key, 'platform.smtp.port'));
      await db
        .insert(settingsTable)
        .values({ key: 'platform.smtp.from_email', value: 'panel@example.test' });
      const result = await importLegacySettings(
        db,
        {
          SMTP_PORT: '2525',
          SMTP_HOST: '127.0.0.1', // the default: no row
          SMTP_FROM_EMAIL: 'file@example.test', // already set in the panel: kept
          META_APP_SECRET: 'meta-secret-value',
          AI_TIMEOUT_MS: 'soon', // invalid: skipped
          DB_URL: 'postgres://ignored', // not a moved key
        },
        t.data.keys,
        t.app.log,
      );
      expect(result.imported.sort()).toEqual(['META_APP_SECRET', 'SMTP_PORT']);
      expect(result.kept).toEqual(['SMTP_FROM_EMAIL']);
      expect(result.invalid.map((i) => i.envKey)).toEqual(['AI_TIMEOUT_MS']);
      const [secretRow] = await db
        .select()
        .from(settingsTable)
        .where(eq(settingsTable.key, 'platform.meta.app_secret'));
      expect(JSON.stringify(secretRow?.value)).not.toContain('meta-secret-value');

      await refreshPlatformConfig(t.config, db, t.data.keys);
      expect(t.config.SMTP_PORT).toBe(2525);
      expect(t.config.META_APP_SECRET).toBe('meta-secret-value');
      expect(t.config.SMTP_FROM_EMAIL).toBe('panel@example.test');

      for (const key of [
        'platform.meta.app_secret',
        'platform.smtp.port',
        'platform.smtp.from_email',
      ]) {
        await db.delete(settingsTable).where(eq(settingsTable.key, key));
      }
      await refreshPlatformConfig(t.config, db, t.data.keys);
    });
  });
});

async function waitFor(check: () => boolean, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
