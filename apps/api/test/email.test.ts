/**
 * Outgoing email (spec §11.6): transport selection between the tenant's SMTP and the platform
 * SMTP, the test email that verifies a tenant's settings, and the `email_log` listing.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { startTestApp, type TestApp } from './support/app.js';
import { asOwner, call, stepUp, type Agent } from './support/auth.js';

interface LogEntry {
  id: string;
  to: string;
  subject: string;
  template: string;
  status: 'queued' | 'sent' | 'failed';
  error: string | null;
}
interface TestResult {
  status: 'sent' | 'failed';
  source: 'tenant' | 'platform' | null;
  error: string | null;
  verifiedAt: string | null;
}

async function put(t: TestApp, agent: Agent, key: string, value: unknown) {
  const res = await call(t, agent, {
    method: 'PUT',
    url: `/v1/settings/${key}`,
    payload: { value },
  });
  if (res.statusCode !== 200) throw new Error(`put ${key} failed: ${res.body}`);
}

async function setting(t: TestApp, agent: Agent, key: string): Promise<unknown> {
  const res = await call(t, agent, { url: '/v1/settings' });
  return (res.json() as { key: string; value: unknown }[]).find((s) => s.key === key)?.value;
}

async function sendTest(t: TestApp, agent: Agent, to = 'probe@example.test') {
  return call(t, agent, { method: 'POST', url: '/v1/email/test', payload: { to } });
}

async function latestLog(t: TestApp, agent: Agent): Promise<LogEntry | undefined> {
  const res = await call(t, agent, { url: '/v1/email/log?limit=1' });
  expect(res.statusCode).toBe(200);
  return (res.json() as { items: LogEntry[] }).items[0];
}

let invitations = 0;
/** Invites a fresh address as the tenant owner: an authenticated, unthrottled templated email. */
async function triggerTenantEmail(t: TestApp, agent: Agent) {
  const roles = await call(t, agent, { url: '/v1/roles' });
  const viewer = (roles.json() as { id: string; key: string }[]).find((r) => r.key === 'viewer');
  const res = await call(t, agent, {
    method: 'POST',
    url: '/v1/invitations',
    payload: { email: `invitee-${++invitations}@${agent.slug}.test`, roleId: viewer?.id ?? '' },
  });
  expect(res.statusCode).toBe(201);
}

describe('email', () => {
  let t: TestApp;
  let owner: Agent;
  let acme: Agent;
  let acmeStepped: Agent;
  let ownerStepped: Agent;
  beforeAll(async () => {
    t = await startTestApp({
      config: { TENANCY_MODE: 'multi', TENANCY_RESOLUTION: 'path' },
      tenants: [{ slug: 'acme' }],
    });
    owner = await asOwner(t, 'admin');
    acme = await asOwner(t, 'acme');
    acmeStepped = await stepUp(t, await asOwner(t, 'acme'), t.owners.acme?.password ?? '');
    ownerStepped = await stepUp(t, await asOwner(t, 'admin'), t.owner.password);
  }, 180_000);
  afterAll(async () => {
    await t.close();
  });
  beforeEach(() => {
    t.mailers.platform = t.mailers.platformMailer;
    t.mailers.platformMailer.sent.length = 0;
    t.mailers.tenant.sent.length = 0;
    t.mailers.created.length = 0;
    t.config.SMTP_TENANT_FALLBACK_TO_PLATFORM = true;
  });

  it('uses the platform SMTP for a tenant without SMTP settings when fallback is allowed', async () => {
    await triggerTenantEmail(t, acme);
    expect(t.mailers.platformMailer.sent).toHaveLength(1);
    expect(t.mailers.tenant.sent).toHaveLength(0);
    const entry = await latestLog(t, acme);
    expect(entry).toMatchObject({ template: 'invitation', status: 'sent' });
  });

  it('records email_not_configured when neither the tenant nor the platform can send', async () => {
    t.mailers.platform = null;
    await triggerTenantEmail(t, acme);
    expect(t.mailers.platformMailer.sent).toHaveLength(0);
    const entry = await latestLog(t, acme);
    expect(entry).toMatchObject({ status: 'failed', error: 'email_not_configured' });
  });

  it('honours the operator switch SMTP_TENANT_FALLBACK_TO_PLATFORM', async () => {
    t.config.SMTP_TENANT_FALLBACK_TO_PLATFORM = false;
    await triggerTenantEmail(t, acme);
    expect(t.mailers.platformMailer.sent).toHaveLength(0);
    expect((await latestLog(t, acme))?.status).toBe('failed');
  });

  it('honours the tenant switch email.fallback_to_platform', async () => {
    await put(t, acme, 'email.fallback_to_platform', false);
    await triggerTenantEmail(t, acme);
    expect(t.mailers.platformMailer.sent).toHaveLength(0);
    expect((await latestLog(t, acme))?.status).toBe('failed');
    await put(t, acme, 'email.fallback_to_platform', true);
  });

  it('requires step-up and a tenant SMTP for the test email', async () => {
    const cold = await sendTest(t, acme);
    expect(cold.statusCode).toBe(403);
    expect((cold.json() as { code: string }).code).toBe('step_up_required');
    const none = await sendTest(t, acmeStepped);
    expect(none.statusCode).toBe(200);
    expect(none.json()).toMatchObject({
      status: 'failed',
      error: 'email_not_configured',
      verifiedAt: null,
    });
    expect(t.mailers.platformMailer.sent).toHaveLength(0);
  });

  it('sends the test email over the tenant SMTP even when unverified and stores verified_at', async () => {
    await put(t, acmeStepped, 'email.smtp.host', 'smtp.acme.test');
    await put(t, acmeStepped, 'email.smtp.port', 2525);
    await put(t, acmeStepped, 'email.smtp.user', 'acme');
    await put(t, acmeStepped, 'email.smtp.password', 'hunter22');
    await put(t, acmeStepped, 'email.smtp.from_email', 'noreply@acme.test');
    expect(await setting(t, acme, 'email.smtp.verified_at')).toBeNull();

    // Unverified: routine mail still goes through the platform.
    await triggerTenantEmail(t, acme);
    expect(t.mailers.platformMailer.sent).toHaveLength(1);
    expect(t.mailers.tenant.sent).toHaveLength(0);

    const res = await sendTest(t, acmeStepped, 'ops@acme.test');
    expect(res.statusCode).toBe(200);
    const body = res.json() as TestResult;
    expect(body.status).toBe('sent');
    expect(body.source).toBe('tenant');
    expect(body.verifiedAt).toMatch(/^\d{4}-/);
    expect(t.mailers.tenant.sent).toHaveLength(1);
    expect(t.mailers.tenant.sent[0]).toMatchObject({ to: 'ops@acme.test', template: 'test' });
    expect(t.mailers.tenant.sent[0]?.text).toContain(t.owners.acme?.email);
    // The transport was built from the decrypted tenant settings, never logged or returned.
    expect(t.mailers.created.at(-1)).toMatchObject({
      host: 'smtp.acme.test',
      port: 2525,
      user: 'acme',
      password: 'hunter22',
      fromEmail: 'noreply@acme.test',
    });
    expect(JSON.stringify(body)).not.toContain('hunter22');
    expect(await setting(t, acme, 'email.smtp.verified_at')).toBe(body.verifiedAt);

    // Verified: routine mail now uses the tenant SMTP.
    await triggerTenantEmail(t, acme);
    expect(t.mailers.tenant.sent).toHaveLength(2);
    expect(t.mailers.platformMailer.sent).toHaveLength(1);
  });

  it('keeps verified_at read-only for clients and resets it when any smtp setting changes', async () => {
    const forged = await call(t, acmeStepped, {
      method: 'PUT',
      url: '/v1/settings/email.smtp.verified_at',
      payload: { value: null },
    });
    expect(forged.statusCode).toBe(400);
    expect(await setting(t, acme, 'email.smtp.verified_at')).not.toBeNull();

    await put(t, acmeStepped, 'email.smtp.host', 'smtp2.acme.test');
    expect(await setting(t, acme, 'email.smtp.verified_at')).toBeNull();
    // Back to the platform until the tenant verifies again.
    await triggerTenantEmail(t, acme);
    expect(t.mailers.platformMailer.sent).toHaveLength(1);
    expect(t.mailers.tenant.sent).toHaveLength(0);
  });

  it('records a failed delivery with the provider error and the queue retries it', async () => {
    t.mailers.platformMailer.failNext(new Error('ECONNREFUSED 127.0.0.1:25'));
    await triggerTenantEmail(t, acme);
    // Invitations go through the `email.send` job (spec §11.6): the failed attempt is logged
    // and the retry lands right after it.
    const res = await call(t, acme, { url: '/v1/email/log?limit=2' });
    const [retry, failed] = (res.json() as { items: LogEntry[] }).items;
    expect(failed).toMatchObject({ status: 'failed', error: 'ECONNREFUSED 127.0.0.1:25' });
    expect(retry).toMatchObject({ status: 'sent', to: failed?.to });
  });

  it('sends system-tenant mail over the platform SMTP and fails cleanly without one', async () => {
    const res = await sendTest(t, ownerStepped, 'root@example.test');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'sent', source: 'platform', verifiedAt: null });
    expect(t.mailers.platformMailer.sent).toHaveLength(1);
    t.mailers.platform = null;
    const off = await sendTest(t, ownerStepped, 'root@example.test');
    expect(off.json()).toMatchObject({ status: 'failed', error: 'email_not_configured' });
  });

  it('lists the log newest first with filters and cursor pagination, per tenant', async () => {
    const all = await call(t, acme, { url: '/v1/email/log?limit=3' });
    expect(all.statusCode).toBe(200);
    const page1 = all.json() as { items: LogEntry[]; nextCursor: string | null };
    expect(page1.items).toHaveLength(3);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = (
      await call(t, acme, {
        url: `/v1/email/log?limit=3&cursor=${encodeURIComponent(page1.nextCursor ?? '')}`,
      })
    ).json() as { items: LogEntry[] };
    expect(page2.items.length).toBeGreaterThan(0);
    expect(new Set([...page1.items, ...page2.items].map((e) => e.id)).size).toBe(
      page1.items.length + page2.items.length,
    );

    const failed = (await call(t, acme, { url: '/v1/email/log?status=failed' })).json() as {
      items: LogEntry[];
    };
    expect(failed.items.length).toBeGreaterThan(0);
    expect(failed.items.every((e) => e.status === 'failed')).toBe(true);
    const tests = (await call(t, acme, { url: '/v1/email/log?template=test' })).json() as {
      items: LogEntry[];
    };
    expect(tests.items.every((e) => e.template === 'test')).toBe(true);
    expect(tests.items.length).toBeGreaterThanOrEqual(2);
    const byTo = (await call(t, acme, { url: '/v1/email/log?q=ops%40acme' })).json() as {
      items: LogEntry[];
    };
    expect(byTo.items.length).toBe(1);
    expect(byTo.items[0]?.to).toBe('ops@acme.test');

    // The system tenant never sees acme's rows.
    const system = (await call(t, owner, { url: '/v1/email/log?q=acme.test' })).json() as {
      items: LogEntry[];
    };
    expect(system.items).toHaveLength(0);
    expect((await call(t, acme, { url: '/v1/email/log?status=bogus' })).statusCode).toBe(422);
  });

  it('rejects anonymous callers', async () => {
    const anon = await call(t, { slug: 'acme', cookie: '' }, { url: '/v1/email/log' });
    expect(anon.statusCode).toBe(401);
  });
});
