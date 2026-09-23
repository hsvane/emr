/**
 * Multi-tenant lifecycle (spec §6.3, §6.5, §6.6, §17.3): provisioning against the embedded
 * Postgres (the test server doubles as `DB_ADMIN_URL`), retry and abort after a failed step,
 * suspension and restore, deprovisioning, impersonation and the tenant-hint resolution matrix.
 */
import { desc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createTenantPool } from '@mjolnir/db';
import { tenantCronState, tenantMigrationRuns, tenants } from '@mjolnir/db/schema/platform';
import { scheduledTasks } from '@mjolnir/db/schema/tenant';

import { startTestApp, type TestApp } from './support/app.js';
import {
  type Agent,
  anonymous,
  asOwner,
  call,
  cookieOf,
  linkIn,
  login,
  stepUp,
} from './support/auth.js';
import { createScheduler, type Scheduler } from '../src/jobs/scheduler.js';
import { sessionCookieName } from '../src/lib/cookies.js';
import { TASK_JOB } from '../src/lib/jobs-registry.js';
import { assertModeSwitchAllowed } from '../src/modules/tenants/service.js';
import { tenantHint, type HintInputs } from '../src/plugins/ctx.js';

interface DetailBody {
  tenant: { id: string; slug: string; status: string; schemaVersion: number };
  requiredSchemaVersion: number;
  schemaBehind: boolean;
  failedStep: string | null;
  runs: { kind: string; status: string; step: string | null }[];
  activeImpersonations: number;
}

describe('tenants (multi mode)', () => {
  let t: TestApp;
  let admin: Agent;
  let adminUrl: string;
  let scheduler: Scheduler;
  let clock = new Date();

  beforeAll(async () => {
    t = await startTestApp({
      config: { TENANCY_MODE: 'multi', TENANCY_RESOLUTION: 'path' },
      tenants: [{ slug: 'acme' }],
    });
    // The suite logs in far more often than the per-IP budget allows.
    vi.spyOn(t.stores.rateLimit, 'hit').mockResolvedValue({
      allowed: true,
      remaining: 1,
      resetAt: new Date(Date.now() + 60_000),
    });
    // The embedded server is the managed-tenant host too; the config object is shared with the
    // running app and the job runtime, so the URL becomes visible to both at once.
    adminUrl = t.adminUrl;
    t.config.DB_ADMIN_URL = adminUrl;
    let owner = await asOwner(t, 'admin');
    const me = (await call(t, owner, { url: '/auth/me' })).json() as { user: { id: string } };
    const granted = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/users/${me.user.id}`,
      payload: { roles: ['owner', 'platform_admin'] },
    });
    if (granted.statusCode !== 200) throw new Error(`grant failed: ${granted.body}`);
    owner = await asOwner(t, 'admin');
    admin = await stepUp(t, owner, t.owner.password);
    scheduler = createScheduler({
      services: t.runtime.services,
      runtime: t.runtime,
      now: () => clock,
    });
  }, 180_000);

  afterAll(async () => {
    await t?.close();
  });

  const platform = (options: Parameters<typeof call>[2]) => call(t, admin, options);
  const detail = async (id: string): Promise<DetailBody> => {
    const res = await platform({ url: `/platform/tenants/${id}` });
    if (res.statusCode !== 200) throw new Error(`detail failed: ${res.body}`);
    return res.json() as DetailBody;
  };
  const create = async (body: Record<string, unknown>) => {
    const res = await platform({
      method: 'POST',
      url: '/platform/tenants',
      payload: {
        name: body.slug,
        ownerEmail: `owner@${String(body.slug)}.example.com`,
        dbMode: 'managed',
        ...body,
      },
    });
    return res;
  };
  const acmeId = () => {
    const id = t.tenantIds['acme'];
    if (!id) throw new Error('acme missing');
    return id;
  };
  const databaseExists = async (name: string): Promise<boolean> => {
    if (t.dialect === 'mariadb') {
      const result = await t.data.system.read.execute(
        sql`select count(*) as n from information_schema.schemata where schema_name = ${name}`,
      );
      const rows = result as unknown as [{ n: number | string }[], unknown];
      return Number(rows[0][0]?.n) > 0;
    }
    const result = await t.data.system.read.execute(
      sql`select count(*)::int as n from pg_database where datname = ${name}`,
    );
    return Number((result.rows[0] as { n: number | string }).n) > 0;
  };
  const tenantRow = async (id: string) => {
    const [row] = await t.data.system.read.select().from(tenants).where(eq(tenants.id, id));
    if (!row) throw new Error('tenant row missing');
    return row;
  };
  const runsOf = async (tenantId: string) =>
    (
      await t.data.system.read
        .select()
        .from(tenantMigrationRuns)
        .where(eq(tenantMigrationRuns.tenantId, tenantId))
        .orderBy(desc(tenantMigrationRuns.startedAt))
    ).map((run) => `${run.kind}:${run.status}`);
  const cronStateRows = (tenantId: string) =>
    t.data.system.read.select().from(tenantCronState).where(eq(tenantCronState.tenantId, tenantId));
  const withBrokenAdminUrl = async <T>(fn: () => Promise<T>): Promise<T> => {
    const broken = new URL(adminUrl);
    broken.password = `${broken.password}-wrong`;
    t.config.DB_ADMIN_URL = broken.toString();
    try {
      return await fn();
    } finally {
      t.config.DB_ADMIN_URL = adminUrl;
    }
  };

  describe('provisioning', () => {
    it('refuses reserved and taken slugs', async () => {
      const reserved = await create({ slug: 'api' });
      expect(reserved.statusCode).toBe(422);
      expect(reserved.json()).toMatchObject({
        code: 'validation_failed',
        errors: [{ path: '/body/slug', code: 'reserved_slug' }],
      });
      const taken = await create({ slug: 'acme' });
      expect(taken.statusCode).toBe(409);
      expect(taken.json()).toMatchObject({ code: 'conflict' });
    });

    it('checks an external DSN before accepting it', async () => {
      const empty = await t.testDb.createDatabase('external_empty');
      const ok = await platform({
        method: 'POST',
        url: '/platform/tenants/test-dsn',
        payload: { dsn: empty },
      });
      expect(ok.statusCode).toBe(200);
      expect(ok.json()).toMatchObject({
        ok: true,
        content: 'empty',
        schemaVersion: 0,
        canCreate: true,
      });

      const system = await platform({
        method: 'POST',
        url: '/platform/tenants/test-dsn',
        payload: { dsn: t.config.DB_URL },
      });
      expect(system.json()).toMatchObject({ ok: true, content: 'mjolnir' });

      const foreign = await t.testDb.createDatabase('external_foreign');
      const foreignPool = createTenantPool({
        name: 'foreign',
        url: foreign,
        max: 1,
        config: t.config,
        service: 'test',
        log: t.loggers.logger,
      });
      try {
        await foreignPool.db.execute(sql`create table legacy_orders (id int)`);
      } finally {
        await foreignPool.close();
      }
      const rejected = await platform({
        method: 'POST',
        url: '/platform/tenants/test-dsn',
        payload: { dsn: foreign },
      });
      expect(rejected.json()).toMatchObject({
        ok: false,
        content: 'foreign',
        error: 'database is not empty',
      });

      const unreachable = await platform({
        method: 'POST',
        url: '/platform/tenants/test-dsn',
        payload: { dsn: t.testDb.url('does_not_exist') },
      });
      expect(unreachable.json()).toMatchObject({ ok: false });
      expect((unreachable.json() as { error: string }).error).toMatch(/does_not_exist/);

      const creation = await create({ slug: 'legacy', dbMode: 'external', dsn: foreign });
      expect(creation.statusCode).toBe(422);
      expect(creation.json()).toMatchObject({ code: 'dsn_rejected' });
      const missing = await create({ slug: 'legacy', dbMode: 'external' });
      expect(missing.statusCode).toBe(422);
      expect(missing.json()).toMatchObject({ errors: [{ path: '/body/dsn', code: 'required' }] });
    });

    it('provisions a managed tenant end to end and invites its owner', async () => {
      const before = t.mailer.sent.length;
      const res = await create({ slug: 'nova', name: 'Nova', defaultLocale: 'es' });
      expect(res.statusCode).toBe(202);
      const started = res.json() as DetailBody;
      expect(started.tenant).toMatchObject({ slug: 'nova', status: 'provisioning' });
      // The memory queue ran the job inline: the tenant is already active.
      const after = await detail(started.tenant.id);
      expect(after.tenant.status).toBe('active');
      expect(after.tenant.schemaVersion).toBe(after.requiredSchemaVersion);
      expect(after.schemaBehind).toBe(false);
      expect(after.failedStep).toBeNull();
      // The provisioning run plus the migration it ran inside (newest first).
      expect(after.runs.map((run) => `${run.kind}:${run.status}`)).toEqual([
        'migrate:succeeded',
        'provision:succeeded',
      ]);
      expect(after.runs[1]?.step).toBe('activate');
      expect(await databaseExists(`${t.config.TENANCY_DB_NAME_PREFIX}nova`)).toBe(true);
      expect((await tenantRow(started.tenant.id)).ownerEmail).toBeNull();

      // The owner was invited, not created: the invitation email went out over the platform SMTP.
      const invitation = t.mailer.sent
        .slice(before)
        .find((mail) => mail.to === 'owner@nova.example.com');
      if (!invitation) throw new Error('owner invitation not sent');
      const token = new URL(linkIn(invitation.text)).searchParams.get('token');
      if (!token) throw new Error('invitation carries no token');
      const accepted = await call(t, anonymous('nova'), {
        method: 'POST',
        url: '/auth/invitations/accept',
        payload: { token, name: 'Nova Owner', password: 'Str0ng-nova-owner-pass' },
      });
      expect(accepted.statusCode).toBe(204);
      const owner = await login(
        t,
        { email: 'owner@nova.example.com', password: 'Str0ng-nova-owner-pass' },
        'nova',
      );
      const me = (await call(t, owner, { url: '/auth/me' })).json() as {
        tenant: { slug: string };
        roles: string[];
        locale: string;
      };
      expect(me.tenant.slug).toBe('nova');
      expect(me.roles).toContain('owner');
      expect(me.locale).toBe('es');

      const listed = (await platform({ url: '/platform/tenants?status=active' })).json() as {
        slug: string;
      }[];
      expect(listed.map((tenant) => tenant.slug)).toEqual(expect.arrayContaining(['acme', 'nova']));
      expect(listed.map((tenant) => tenant.slug)).not.toContain('admin');
    });

    it('records the failed step and resumes from it on retry', async () => {
      const res = await withBrokenAdminUrl(() => create({ slug: 'broken' }));
      expect(res.statusCode).toBe(202);
      const id = (res.json() as DetailBody).tenant.id;
      const failed = await detail(id);
      expect(failed.tenant.status).toBe('provisioning');
      expect(failed.failedStep).toBe('create_db');
      expect(failed.runs[0]).toMatchObject({
        kind: 'provision',
        status: 'failed',
        step: 'create_db',
      });

      // A non-admin session cannot reach the failed tenant, it is not served yet.
      const gated = await call(t, anonymous('broken'), { url: '/auth/me' });
      expect(gated.statusCode).toBe(503);
      expect(gated.json()).toMatchObject({ code: 'tenant_unavailable' });

      const retry = await platform({ method: 'POST', url: `/platform/tenants/${id}/retry` });
      expect(retry.statusCode).toBe(202);
      const recovered = await detail(id);
      expect(recovered.tenant.status).toBe('active');
      expect(recovered.failedStep).toBeNull();
      expect(recovered.runs.map((run) => `${run.kind}:${run.status}`)).toEqual([
        'migrate:succeeded',
        'provision:succeeded',
        'provision:failed',
      ]);
      expect(await databaseExists(`${t.config.TENANCY_DB_NAME_PREFIX}broken`)).toBe(true);
      // Retrying an active tenant is a status conflict.
      const again = await platform({ method: 'POST', url: `/platform/tenants/${id}/retry` });
      expect(again.statusCode).toBe(409);
      expect(again.json()).toMatchObject({ code: 'tenant_status_conflict' });
    });

    it('abort deprovisions a failed tenant', async () => {
      const res = await withBrokenAdminUrl(() => create({ slug: 'doomed' }));
      const id = (res.json() as DetailBody).tenant.id;
      expect((await detail(id)).failedStep).toBe('create_db');
      const abort = await platform({ method: 'POST', url: `/platform/tenants/${id}/abort` });
      expect(abort.statusCode).toBe(202);
      expect((abort.json() as DetailBody).tenant.status).toBe('deleting');
      // Deleted tenants leave the platform API: only the row remains, without DSNs.
      const gone = await platform({ url: `/platform/tenants/${id}` });
      expect(gone.statusCode).toBe(404);
      const row = await tenantRow(id);
      expect(row.status).toBe('deleted');
      expect(row.dbUrlEnc).toBeNull();
      expect(await runsOf(id)).toEqual(['deprovision:succeeded', 'provision:failed']);
      expect(await cronStateRows(id)).toHaveLength(0);
    });

    it('purges soft-deleted tenants 30 days later through tenants.maintenance', async () => {
      const [broken] = await t.data.system.read
        .select()
        .from(tenants)
        .where(eq(tenants.slug, 'broken'));
      if (!broken) throw new Error('broken tenant missing');
      // Delete needs a fresh step-up; it soft-deletes and keeps the database for 30 days.
      admin = await stepUp(t, admin, t.owner.password);
      const deleted = await platform({ method: 'DELETE', url: `/platform/tenants/${broken.id}` });
      expect(deleted.statusCode).toBe(200);
      expect((deleted.json() as DetailBody).tenant.status).toBe('deleting');
      expect(await databaseExists(`${t.config.TENANCY_DB_NAME_PREFIX}broken`)).toBe(true);

      const sweep = await platform({
        method: 'POST',
        url: '/platform/crons/tenants.maintenance/run',
        payload: {},
      });
      expect(sweep.statusCode).toBe(202);
      expect((await detail(broken.id)).tenant.status).toBe('deleting');

      await t.data.system.write
        .update(tenants)
        .set({ deletedAt: new Date(Date.now() - 31 * 86_400_000) })
        .where(eq(tenants.id, broken.id));
      const purge = await platform({
        method: 'POST',
        url: '/platform/crons/tenants.maintenance/run',
        payload: {},
      });
      expect(purge.statusCode).toBe(202);
      expect((await tenantRow(broken.id)).status).toBe('deleted');
      expect(await databaseExists(`${t.config.TENANCY_DB_NAME_PREFIX}broken`)).toBe(false);
      expect(await cronStateRows(broken.id)).toHaveLength(0);
    });
  });

  describe('suspension', () => {
    let acmeOwner: Agent;
    let routineId: string;

    it('revokes sessions, refuses requests and stops the cron fan-out', async () => {
      acmeOwner = await asOwner(t, 'acme');
      const routine = await call(t, acmeOwner, {
        method: 'POST',
        url: '/v1/scheduled-tasks',
        payload: {
          name: 'Hourly export',
          taskKey: 'audit.export',
          params: { from: '2026-01-01T00:00:00.000Z', to: '2026-01-02T00:00:00.000Z' },
          schedule: '0 * * * *',
        },
      });
      expect(routine.statusCode).toBe(201);
      routineId = (routine.json() as { id: string }).id;

      const suspended = await platform({
        method: 'POST',
        url: `/platform/tenants/${acmeId()}/suspend`,
      });
      expect(suspended.statusCode).toBe(200);
      expect((suspended.json() as DetailBody).tenant.status).toBe('suspended');
      const refused = await call(t, acmeOwner, { url: '/auth/me' });
      expect(refused.statusCode).toBe(423);
      expect(refused.json()).toMatchObject({ code: 'tenant_suspended' });
      const loginRefused = await call(t, anonymous('acme'), {
        method: 'POST',
        url: '/auth/login',
        payload: t.owners['acme'],
      });
      expect(loginRefused.statusCode).toBe(423);
      const twice = await platform({
        method: 'POST',
        url: `/platform/tenants/${acmeId()}/suspend`,
      });
      expect(twice.statusCode).toBe(409);

      // A tick far in the future finds every routine due, but the suspended tenant is skipped.
      t.queue.hold = true;
      try {
        clock = new Date(Date.now() + 7 * 86_400_000);
        await scheduler.tick();
        const acmeJobs = t.queue
          .pending()
          .filter((job) => job.name === TASK_JOB && job.tenantId === acmeId());
        expect(acmeJobs).toHaveLength(0);
      } finally {
        for (const job of t.queue.pending()) await t.queue.cancel(job.id);
        t.queue.hold = false;
        clock = new Date();
      }
    });

    it('restore serves the tenant again without replaying the missed runs', async () => {
      const tenant = await t.data.tenants.resolve({ slug: 'acme' });
      if (!tenant) throw new Error('acme missing');
      const acmeDb = await t.data.tenants.routerFor(tenant);
      // The routine fell due during the suspension.
      await acmeDb.write
        .update(scheduledTasks)
        .set({ nextRunAt: new Date(Date.now() - 3 * 3_600_000) })
        .where(eq(scheduledTasks.id, routineId));

      const restored = await platform({
        method: 'POST',
        url: `/platform/tenants/${acmeId()}/restore`,
      });
      expect(restored.statusCode).toBe(200);
      expect((restored.json() as DetailBody).tenant.status).toBe('active');
      const [row] = await acmeDb.read
        .select()
        .from(scheduledTasks)
        .where(eq(scheduledTasks.id, routineId));
      expect(row?.nextRunAt?.getTime()).toBeGreaterThan(Date.now());

      t.queue.hold = true;
      try {
        clock = new Date();
        await scheduler.tick();
        const acmeJobs = t.queue
          .pending()
          .filter((job) => job.name === TASK_JOB && job.tenantId === acmeId());
        expect(acmeJobs).toHaveLength(0);
      } finally {
        for (const job of t.queue.pending()) await t.queue.cancel(job.id);
        t.queue.hold = false;
      }

      // The old session was revoked with the suspension; a new login works.
      const stale = await call(t, acmeOwner, { url: '/auth/me' });
      expect(stale.statusCode).toBe(401);
      acmeOwner = await asOwner(t, 'acme');
      expect((await call(t, acmeOwner, { url: '/auth/me' })).statusCode).toBe(200);
    });
  });

  describe('impersonation', () => {
    let acmeOwner: Agent;
    const impersonate = (body: Record<string, unknown> = { reason: 'ticket #42' }) =>
      platform({ method: 'POST', url: `/platform/tenants/${acmeId()}/impersonate`, payload: body });
    const asSupport = (res: { cookies: { name: string; value: string }[] }): Agent => ({
      slug: 'acme',
      cookie: cookieOf(t, res as never, 'acme'),
    });

    beforeAll(async () => {
      acmeOwner = await asOwner(t, 'acme');
    });

    it('needs a fresh step-up and returns a session bound to the tenant', async () => {
      // A cookie-less platform key or an aged step-up is refused before anything is created.
      const aged = { ...admin };
      vi.useFakeTimers({ now: Date.now() + 6 * 60_000, toFake: ['Date'] });
      try {
        const stale = await impersonate();
        expect(stale.statusCode).toBe(403);
        expect(stale.json()).toMatchObject({ code: 'step_up_required' });
      } finally {
        vi.useRealTimers();
      }
      admin = await stepUp(t, aged, t.owner.password);
      const started = await impersonate();
      expect(started.statusCode).toBe(201);
      const body = started.json() as {
        id: string;
        tenantId: string;
        roleKey: string;
        expiresAt: string;
        panelUrl: string;
      };
      expect(body).toMatchObject({ tenantId: acmeId(), roleKey: 'admin' });
      expect(body.panelUrl).toContain('/acme');
      const cookie = started.cookies.find(
        (c) => c.name === sessionCookieName(t.app.cookies, 'acme'),
      );
      expect(cookie?.value).toBeTruthy();

      const support = asSupport(started);
      const me = (await call(t, support, { url: '/auth/me' })).json() as {
        user: unknown;
        roles: string[];
        permissions: string[];
        impersonation: { reason: string; roleKey: string } | null;
      };
      expect(me.user).toBeNull();
      expect(me.roles).toEqual(['admin']);
      expect(me.impersonation).toMatchObject({ reason: 'ticket #42', roleKey: 'admin' });
      expect(me.permissions.some((p) => p.startsWith('platform.'))).toBe(false);
      expect(me.permissions).toContain('users.read');
      expect((await detail(acmeId())).activeImpersonations).toBe(1);

      // The tenant's audit log records the support actor.
      const audit = await call(t, support, { url: '/v1/users' });
      expect(audit.statusCode).toBe(200);

      // The support session never reaches the platform scope, under either cookie name.
      const viaAcme = await call(t, support, { url: '/platform/tenants' });
      expect(viaAcme.statusCode).toBe(403);
      expect(viaAcme.json()).toMatchObject({ code: 'tenant_mismatch' });
      const renamed = support.cookie.replace(
        sessionCookieName(t.app.cookies, 'acme'),
        sessionCookieName(t.app.cookies, 'admin'),
      );
      const viaAdmin = await call(
        t,
        { slug: 'admin', cookie: renamed },
        { url: '/platform/tenants' },
      );
      expect(viaAdmin.statusCode).toBe(403);
      expect(viaAdmin.json()).toMatchObject({ code: 'tenant_mismatch' });

      // Step-up actions are out of reach: impersonation cannot re-authenticate.
      const reauth = await call(t, support, {
        method: 'POST',
        url: '/auth/reauth',
        payload: { password: 'x' },
      });
      expect(reauth.statusCode).toBe(403);

      // Logout closes the record in both audit logs and kills the session.
      const logout = await call(t, support, { method: 'POST', url: '/auth/logout' });
      expect(logout.statusCode).toBe(204);
      expect((await call(t, support, { url: '/auth/me' })).statusCode).toBe(401);
      expect((await detail(acmeId())).activeImpersonations).toBe(0);
    });

    it('is ended immediately when the tenant turns it off, and refused while it is off', async () => {
      admin = await stepUp(t, admin, t.owner.password);
      const started = await impersonate();
      expect(started.statusCode).toBe(201);
      const support = asSupport(started);
      expect((await call(t, support, { url: '/auth/me' })).statusCode).toBe(200);

      const off = await call(t, acmeOwner, {
        method: 'PUT',
        url: '/v1/settings/security.impersonation_enabled',
        payload: { value: false },
      });
      expect(off.statusCode).toBe(200);
      expect((await call(t, support, { url: '/auth/me' })).statusCode).toBe(401);
      expect((await detail(acmeId())).activeImpersonations).toBe(0);
      const refused = await impersonate();
      expect(refused.statusCode).toBe(403);
      expect(refused.json()).toMatchObject({ code: 'impersonation_disabled' });

      await call(t, acmeOwner, {
        method: 'PUT',
        url: '/v1/settings/security.impersonation_enabled',
        payload: { value: true },
      });
      const none = await call(t, acmeOwner, {
        method: 'PUT',
        url: '/v1/settings/security.support_access_role',
        payload: { value: 'none' },
      });
      expect(none.statusCode).toBe(200);
      const noRole = await impersonate();
      expect(noRole.statusCode).toBe(403);
      expect(noRole.json()).toMatchObject({ code: 'impersonation_disabled' });

      const ghost = await call(t, acmeOwner, {
        method: 'PUT',
        url: '/v1/settings/security.support_access_role',
        payload: { value: 'ghost_role' },
      });
      expect(ghost.statusCode).toBe(200);
      const missing = await impersonate();
      expect(missing.statusCode).toBe(409);
      expect(missing.json()).toMatchObject({ code: 'impersonation_role_missing' });
      await call(t, acmeOwner, {
        method: 'PUT',
        url: '/v1/settings/security.support_access_role',
        payload: { value: 'admin' },
      });
    });

    it('is refused platform-wide by TENANCY_IMPERSONATION_ENABLED and for non-active tenants', async () => {
      admin = await stepUp(t, admin, t.owner.password);
      t.config.TENANCY_IMPERSONATION_ENABLED = false;
      try {
        const refused = await impersonate();
        expect(refused.statusCode).toBe(403);
        expect(refused.json()).toMatchObject({ code: 'impersonation_disabled' });
      } finally {
        t.config.TENANCY_IMPERSONATION_ENABLED = true;
      }
      await platform({ method: 'POST', url: `/platform/tenants/${acmeId()}/suspend` });
      try {
        const suspended = await impersonate();
        expect(suspended.statusCode).toBe(409);
        expect(suspended.json()).toMatchObject({ code: 'tenant_status_conflict' });
      } finally {
        await platform({ method: 'POST', url: `/platform/tenants/${acmeId()}/restore` });
      }
      const short = await impersonate({ reason: 'x' });
      expect(short.statusCode).toBe(422);
    });
  });

  describe('platform', () => {
    it('reports every tenant database in /platform/health/tenants', async () => {
      const res = await platform({ url: '/platform/health/tenants' });
      expect(res.statusCode).toBe(200);
      const body = res.json() as {
        requiredSchemaVersion: number;
        tenants: { slug: string; database: string; status: string; schemaBehind: boolean }[];
      };
      const bySlug = new Map(body.tenants.map((row) => [row.slug, row]));
      expect(bySlug.get('acme')).toMatchObject({
        database: 'ok',
        status: 'active',
        schemaBehind: false,
      });
      expect(bySlug.get('nova')).toMatchObject({ database: 'ok', status: 'active' });
      // Deleted tenants are gone from the platform listing.
      expect(bySlug.has('doomed')).toBe(false);
      expect(bySlug.has('admin')).toBe(false);
    });

    it('refuses TENANCY_MODE=single while non-system tenants are active', async () => {
      await expect(
        assertModeSwitchAllowed({ TENANCY_MODE: 'single' }, t.data.system.write),
      ).rejects.toThrow(/non-system tenant\(s\) are active/);
      await expect(
        assertModeSwitchAllowed({ TENANCY_MODE: 'multi' }, t.data.system.write),
      ).resolves.toBeUndefined();
      const active = (await platform({ url: '/platform/tenants?status=active' })).json() as {
        id: string;
      }[];
      for (const tenant of active) {
        await platform({ method: 'POST', url: `/platform/tenants/${tenant.id}/suspend` });
      }
      try {
        await expect(
          assertModeSwitchAllowed({ TENANCY_MODE: 'single' }, t.data.system.write),
        ).resolves.toBeUndefined();
      } finally {
        for (const tenant of active) {
          await platform({ method: 'POST', url: `/platform/tenants/${tenant.id}/restore` });
        }
      }
    });

    it('resolves the hint per topology (multi mode, path resolution here)', async () => {
      // No hint at all: tenant routes need one, platform routes fall back to the system tenant.
      const none = await t.app.inject({ url: '/auth/me' });
      expect(none.statusCode).toBe(404);
      expect(none.json()).toMatchObject({ code: 'tenant_not_found' });
      const platformNoHint = await t.app.inject({
        url: '/platform/tenants',
        headers: { cookie: admin.cookie },
      });
      expect(platformNoHint.statusCode).toBe(200);
      // Referer under the path prefix carries the slug (panel same-origin call).
      const viaPath = await t.app.inject({
        url: '/auth/me',
        headers: { referer: `http://localhost${t.config.TENANCY_PATH_PREFIX}/acme/users` },
      });
      expect(viaPath.statusCode).toBe(401);
      // The subdomain is ignored under path resolution.
      const viaSubdomain = await t.app.inject({
        url: '/auth/me',
        headers: { host: 'acme.localhost' },
      });
      expect(viaSubdomain.statusCode).toBe(404);
      // Unknown or malformed slugs are not found; a platform call hinted at a tenant is a mismatch.
      const unknown = await t.app.inject({ url: '/auth/me', headers: { 'x-tenant': 'nope' } });
      expect(unknown.statusCode).toBe(404);
      const malformed = await t.app.inject({
        url: '/auth/me',
        headers: { 'x-tenant': 'NOT VALID!' },
      });
      expect(malformed.statusCode).toBe(404);
      const hinted = await t.app.inject({
        url: '/platform/tenants',
        headers: { 'x-tenant': 'acme', cookie: admin.cookie },
      });
      expect(hinted.statusCode).toBe(403);
      expect(hinted.json()).toMatchObject({ code: 'tenant_mismatch' });
    });
  });
});

describe('tenantHint (resolution matrix)', () => {
  const base: Omit<HintInputs, 'headers' | 'resolution'> = {
    pathPrefix: '/site',
    baseDomain: 'example.com',
    adminSubdomain: 'admin',
    apiSubdomain: 'api',
    systemSlug: 'admin',
    apiKeyPrefix: 'mj',
  };
  const key = `mj_acme_${'a'.repeat(32)}`;
  const hint = (resolution: HintInputs['resolution'], headers: HintInputs['headers']) =>
    tenantHint({ ...base, resolution, headers });

  describe.each(['path', 'subdomain', 'both'] as const)('%s', (resolution) => {
    const path = resolution !== 'subdomain';
    const subdomain = resolution !== 'path';

    it('takes the API key slug first, then X-Tenant', () => {
      expect(
        hint(resolution, {
          authorization: `Bearer ${key}`,
          'x-tenant': 'other',
          host: 'beta.example.com',
        }),
      ).toEqual({ slug: 'acme', source: 'api_key' });
      expect(hint(resolution, { 'x-tenant': ' Acme ', host: 'beta.example.com' })).toEqual({
        slug: 'acme',
        source: 'header',
      });
      // A bearer that is not an API key does not hint.
      expect(hint(resolution, { authorization: 'Bearer something-else' })).toBeNull();
    });

    it(`${path ? 'reads' : 'ignores'} the path prefix in Referer`, () => {
      const result = hint(resolution, { referer: 'https://panel.example.com/site/Acme/users' });
      expect(result).toEqual(path ? { slug: 'acme', source: 'path' } : null);
      expect(hint(resolution, { referer: 'https://panel.example.com/other/acme' })).toBeNull();
      expect(hint(resolution, { referer: 'not a url' })).toBeNull();
    });

    it(`${subdomain ? 'reads' : 'ignores'} the subdomain of Origin or Host`, () => {
      expect(
        hint(resolution, { origin: 'https://acme.example.com', host: 'api.example.com' }),
      ).toEqual(subdomain ? { slug: 'acme', source: 'subdomain' } : null);
      expect(hint(resolution, { host: 'acme.example.com:8443' })).toEqual(
        subdomain ? { slug: 'acme', source: 'subdomain' } : null,
      );
      expect(hint(resolution, { host: 'admin.example.com' })).toEqual(
        subdomain ? { slug: 'admin', source: 'subdomain' } : null,
      );
      // The API host, nested labels and foreign domains never hint.
      expect(hint(resolution, { host: 'api.example.com' })).toBeNull();
      expect(hint(resolution, { host: 'a.b.example.com' })).toBeNull();
      expect(hint(resolution, { host: 'acme.other.com' })).toBeNull();
      expect(hint(resolution, { origin: 'nonsense', host: 'example.com' })).toBeNull();
    });
  });

  it('prefers the path over the subdomain when both apply', () => {
    expect(
      hint('both', { referer: 'https://acme.example.com/site/beta/', host: 'acme.example.com' }),
    ).toEqual({ slug: 'beta', source: 'path' });
  });
});
