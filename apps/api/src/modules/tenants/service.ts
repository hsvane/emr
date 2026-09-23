/**
 * Tenant lifecycle and impersonation (spec §6.5, §6.6, §17.3). Everything here runs under the
 * system tenant's `ctx`: registry rows live in the system database, the tenant databases are
 * only reached through `data.tenants.routerFor` (impersonation role lookup, restore, health).
 * The long-running steps (provision, migrate, deprovision) are jobs in `jobs.ts`; the routes
 * enqueue them and answer 202 with the current detail.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Logger } from 'pino';

import type { MjolnirConfig } from '@mjolnir/config';
import { randomToken, sha256 } from '@mjolnir/crypto';
import {
  REQUIRED_TENANT_SCHEMA_VERSION,
  TenantUnavailableError,
  type Db,
  encryptDbUrl,
  encryptReadonlyDbUrl,
  newId,
  toTenantRecord,
  validateExternalDsn,
} from '@mjolnir/db';
import type { Tenant } from '@mjolnir/schemas';

import {
  countActiveNonSystemTenants,
  findTenantRowById,
  findTenantRowBySlug,
  insertImpersonationRow,
  insertTenantRow,
  lastSucceededMigrationAt,
  latestRunOfKind,
  listMigrationRuns,
  listOpenImpersonations,
  listTenantRows,
  type TenantPatch,
  type TenantRow,
  toMigrationRun,
  toTenant,
  updateTenantRow,
} from './repository.js';
import type {
  CreateTenantBody,
  DsnCheckResult,
  ImpersonateBody,
  ImpersonationStarted,
  TenantDetail,
  TenantsHealth,
  TenantsQuery,
  TestDsnBody,
  UpdateTenantBody,
} from './schemas.js';
import type { DataLayer } from '../../db.js';
import { recomputeForward } from '../../jobs/scheduler.js';
import type { CookiePolicy } from '../../lib/cookies.js';
import {
  auditInTenant,
  endImpersonation,
  type ImpersonationAudit,
} from '../../lib/impersonation.js';
import { AppError } from '../../lib/problem.js';
import { iso } from '../../lib/schemas.js';
import { readSetting } from '../../lib/settings.js';
import { invalidateTenantRegistry } from '../../lib/tenant-registry.js';
import { panelUrl } from '../../lib/urls.js';
import type { Stores } from '../../stores/index.js';
import type { SessionStore } from '../../stores/session-store.js';
import { normalizeEmail } from '../auth/repository.js';
import { setSessionCookie } from '../auth/sessions.js';
import { findRoleByKey } from '../roles/repository.js';

export interface TenantsDeps {
  config: MjolnirConfig;
  data: DataLayer;
  stores: Stores;
  sessions: SessionStore;
  cookies: CookiePolicy;
  log: Logger;
}

/** Slugs that collide with route scopes, the admin subdomain or well-known hostnames. */
export const RESERVED_SLUGS: readonly string[] = [
  'admin',
  'api',
  'app',
  'auth',
  'docs',
  'files',
  'health',
  'mail',
  'platform',
  'public',
  'static',
  'system',
  'v1',
  'webhooks',
  'www',
];

/** Days a `deleting` tenant is kept before `tenant.deprovision` runs (spec §6.5). */
export const PURGE_AFTER_DAYS = 30;

/** The step-up window of impersonation (spec §6.6), tighter than the 15 min default. */
export const IMPERSONATION_STEP_UP_MINUTES = 5;

export interface ProvisionPayload extends Record<string, unknown> {
  targetTenantId: string;
}

function requestAudit(request: FastifyRequest): ImpersonationAudit {
  return {
    requestId: request.ctx.requestId,
    ip: request.ip,
    userAgent: request.headers['user-agent']?.slice(0, 512) ?? null,
  };
}

export function isSlugReserved(config: MjolnirConfig, slug: string): boolean {
  return RESERVED_SLUGS.includes(slug) || slug === config.TENANCY_ADMIN_SUBDOMAIN;
}

/** A non-system tenant by id; the system tenant is configured, never managed here. */
async function loadTenant(db: Db, id: string): Promise<TenantRow> {
  const row = await findTenantRowById(db, id);
  if (!row || row.isSystem || row.status === 'deleted') {
    throw new AppError({ status: 404, code: 'not_found' });
  }
  return row;
}

function expectStatus(row: TenantRow, allowed: readonly TenantRow['status'][]): void {
  if (!allowed.includes(row.status)) {
    throw new AppError({
      status: 409,
      code: 'tenant_status_conflict',
      detail: `tenant is ${row.status}`,
    });
  }
}

// --- read ---------------------------------------------------------------------------------

export async function listTenants(request: FastifyRequest, query: TenantsQuery): Promise<Tenant[]> {
  return (await listTenantRows(request.ctx.db.read, query)).map(toTenant);
}

export async function tenantDetail(db: Db, row: TenantRow): Promise<TenantDetail> {
  const runs = await listMigrationRuns(db, row.id);
  const latestProvision = runs.find((run) => run.kind === 'provision') ?? null;
  const failedStep =
    row.status === 'provisioning' && latestProvision?.status === 'failed'
      ? latestProvision.step
      : null;
  const open = await listOpenImpersonations(db, row.id);
  return {
    tenant: toTenant(row),
    requiredSchemaVersion: REQUIRED_TENANT_SCHEMA_VERSION,
    schemaBehind: row.schemaVersion < REQUIRED_TENANT_SCHEMA_VERSION,
    hasReadonlyDsn: row.dbReadonlyUrlEnc !== null,
    failedStep,
    runs: runs.map(toMigrationRun),
    activeImpersonations: open.length,
  };
}

export async function getTenant(request: FastifyRequest, id: string): Promise<TenantDetail> {
  const db = request.ctx.db.read;
  return tenantDetail(db, await loadTenant(db, id));
}

// --- create / update ------------------------------------------------------------------------

export async function testDsn(deps: TenantsDeps, body: TestDsnBody): Promise<DsnCheckResult> {
  return validateExternalDsn(body.dsn, { ssl: deps.config.DB_SSL, service: 'api' });
}

export async function createTenant(
  deps: TenantsDeps,
  request: FastifyRequest,
  body: CreateTenantBody,
): Promise<TenantDetail> {
  const ctx = request.ctx;
  if (isSlugReserved(deps.config, body.slug)) {
    throw new AppError({
      status: 422,
      code: 'validation_failed',
      errors: [{ path: '/body/slug', code: 'reserved_slug', message: 'reserved slug' }],
    });
  }
  if (await findTenantRowBySlug(ctx.db.write, body.slug)) {
    throw new AppError({ status: 409, code: 'conflict', detail: 'slug is taken' });
  }
  if (body.dbMode === 'external' && !body.dsn) {
    throw new AppError({
      status: 422,
      code: 'validation_failed',
      errors: [{ path: '/body/dsn', code: 'required', message: 'external tenants need a DSN' }],
    });
  }
  if (body.dbMode === 'managed' && !deps.config.DB_ADMIN_URL) {
    throw new AppError({ status: 422, code: 'db_admin_unconfigured' });
  }
  if (body.dsn && body.dbMode === 'external') {
    const check = await testDsn(deps, { dsn: body.dsn });
    if (!check.ok) {
      throw new AppError({
        status: 422,
        code: 'dsn_rejected',
        detail: check.error ?? `database content is ${check.content}`,
      });
    }
  }
  const id = newId();
  const keys = deps.data.keys;
  const row = await ctx.db.transaction(async (tx) => {
    const inserted = await insertTenantRow(tx, {
      id,
      slug: body.slug,
      name: body.name,
      dbMode: body.dbMode,
      defaultLocale: body.defaultLocale ?? deps.config.APP_DEFAULT_LOCALE,
      dbUrlEnc: body.dbMode === 'external' && body.dsn ? encryptDbUrl(keys, id, body.dsn) : null,
      dbReadonlyUrlEnc: body.readonlyDsn ? encryptReadonlyDbUrl(keys, id, body.readonlyDsn) : null,
      ownerEmail: normalizeEmail(body.ownerEmail),
    });
    await ctx.audit({
      action: 'tenants.create',
      entityType: 'tenant',
      entityId: id,
      after: toTenant(inserted),
    });
    return inserted;
  });
  await invalidateTenantRegistry(deps, id);
  const payload: ProvisionPayload = { targetTenantId: id };
  await ctx.jobs.enqueue('tenant.provision', payload);
  return tenantDetail(ctx.db.write, row);
}

export async function updateTenant(
  deps: TenantsDeps,
  request: FastifyRequest,
  id: string,
  body: UpdateTenantBody,
): Promise<TenantDetail> {
  const ctx = request.ctx;
  const row = await loadTenant(ctx.db.write, id);
  const patch: TenantPatch = {};
  if (body.name !== undefined) patch.name = body.name;
  if (body.defaultLocale !== undefined) patch.defaultLocale = body.defaultLocale;
  let poolChanged = false;
  if (body.readonlyDsn !== undefined) {
    if (body.readonlyDsn !== null) {
      const check = await testDsn(deps, { dsn: body.readonlyDsn });
      if (check.error !== null) {
        throw new AppError({ status: 422, code: 'dsn_rejected', detail: check.error });
      }
    }
    patch.dbReadonlyUrlEnc =
      body.readonlyDsn === null ? null : encryptReadonlyDbUrl(deps.data.keys, id, body.readonlyDsn);
    poolChanged = true;
  }
  const updated: TenantRow = { ...row, ...patch };
  await ctx.db.transaction(async (tx) => {
    await updateTenantRow(tx, id, patch);
    await ctx.audit({
      action: 'tenants.update',
      entityType: 'tenant',
      entityId: id,
      before: { ...toTenant(row), hasReadonlyDsn: row.dbReadonlyUrlEnc !== null },
      after: { ...toTenant(updated), hasReadonlyDsn: updated.dbReadonlyUrlEnc !== null },
    });
  });
  await invalidateTenantRegistry(deps, id, { closePool: poolChanged });
  return tenantDetail(ctx.db.write, updated);
}

// --- status transitions ----------------------------------------------------------------------

async function transition(
  request: FastifyRequest,
  row: TenantRow,
  action: string,
  patch: TenantPatch,
): Promise<TenantRow> {
  const ctx = request.ctx;
  const updated: TenantRow = { ...row, ...patch };
  await ctx.db.transaction(async (tx) => {
    await updateTenantRow(tx, row.id, patch);
    await ctx.audit({
      action,
      entityType: 'tenant',
      entityId: row.id,
      before: toTenant(row),
      after: toTenant(updated),
    });
  });
  return updated;
}

/** Revokes every session of the tenant, impersonations included, and closes its pool. */
async function stopServing(
  deps: TenantsDeps,
  request: FastifyRequest,
  tenantId: string,
  reason: 'tenant_suspended' | 'tenant_deleted',
): Promise<void> {
  await endImpersonation(deps, { tenantId }, reason, requestAudit(request));
  await deps.sessions.deleteByTenant(tenantId);
  await invalidateTenantRegistry(deps, tenantId, { closePool: true });
}

export async function suspendTenant(
  deps: TenantsDeps,
  request: FastifyRequest,
  id: string,
): Promise<TenantDetail> {
  const ctx = request.ctx;
  const row = await loadTenant(ctx.db.write, id);
  expectStatus(row, ['active']);
  const updated = await transition(request, row, 'tenants.suspend', {
    status: 'suspended',
    suspendedAt: new Date(),
  });
  await stopServing(deps, request, id, 'tenant_suspended');
  return tenantDetail(ctx.db.write, updated);
}

export async function restoreTenant(
  deps: TenantsDeps,
  request: FastifyRequest,
  id: string,
): Promise<TenantDetail> {
  const ctx = request.ctx;
  const row = await loadTenant(ctx.db.write, id);
  expectStatus(row, ['suspended', 'deleting']);
  const updated = await transition(request, row, 'tenants.restore', {
    status: 'active',
    suspendedAt: null,
    deletedAt: null,
  });
  await invalidateTenantRegistry(deps, id);
  // Crons resume from now; the missed ticks are never replayed (spec §12.6).
  const router = await deps.data.tenants.routerFor(toTenantRecord(updated));
  await recomputeForward(router.write, new Date());
  return tenantDetail(ctx.db.write, updated);
}

export async function deleteTenant(
  deps: TenantsDeps,
  request: FastifyRequest,
  id: string,
): Promise<TenantDetail> {
  const ctx = request.ctx;
  ctx.requireStepUp();
  const row = await loadTenant(ctx.db.write, id);
  expectStatus(row, ['active', 'suspended', 'provisioning']);
  const updated = await transition(request, row, 'tenants.delete', {
    status: 'deleting',
    deletedAt: new Date(),
  });
  await stopServing(deps, request, id, 'tenant_deleted');
  return tenantDetail(ctx.db.write, updated);
}

export async function retryProvisioning(
  deps: TenantsDeps,
  request: FastifyRequest,
  id: string,
): Promise<TenantDetail> {
  const ctx = request.ctx;
  const row = await loadTenant(ctx.db.write, id);
  expectStatus(row, ['provisioning']);
  const latest = await latestRunOfKind(ctx.db.write, id, 'provision');
  if (latest?.status === 'running') {
    throw new AppError({
      status: 409,
      code: 'tenant_status_conflict',
      detail: 'provisioning is running',
    });
  }
  // The audit entry is the only registry write; the job records its own runs.
  await ctx.audit({ action: 'tenants.retry', entityType: 'tenant', entityId: id });
  const payload: ProvisionPayload = { targetTenantId: id };
  await ctx.jobs.enqueue('tenant.provision', payload);
  deps.log.info({ tenantId: id, slug: row.slug }, 'tenant provisioning retried');
  return tenantDetail(ctx.db.write, row);
}

export async function abortProvisioning(
  deps: TenantsDeps,
  request: FastifyRequest,
  id: string,
): Promise<TenantDetail> {
  const ctx = request.ctx;
  const row = await loadTenant(ctx.db.write, id);
  expectStatus(row, ['provisioning']);
  const updated = await transition(request, row, 'tenants.abort', {
    status: 'deleting',
    deletedAt: new Date(),
  });
  await invalidateTenantRegistry(deps, id, { closePool: true });
  const payload: ProvisionPayload = { targetTenantId: id };
  await ctx.jobs.enqueue('tenant.deprovision', payload);
  return tenantDetail(ctx.db.write, updated);
}

export async function migrateTenant(
  deps: TenantsDeps,
  request: FastifyRequest,
  id: string,
): Promise<TenantDetail> {
  const ctx = request.ctx;
  const row = await loadTenant(ctx.db.write, id);
  expectStatus(row, ['active', 'suspended']);
  await ctx.audit({ action: 'tenants.migrate', entityType: 'tenant', entityId: id });
  const payload: ProvisionPayload = { targetTenantId: id };
  await ctx.jobs.enqueue('tenant.migrate', payload);
  deps.log.info({ tenantId: id, slug: row.slug }, 'tenant migration requested');
  return tenantDetail(ctx.db.write, row);
}

// --- impersonation ---------------------------------------------------------------------------

export async function impersonate(
  deps: TenantsDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  id: string,
  body: ImpersonateBody,
): Promise<ImpersonationStarted> {
  const ctx = request.ctx;
  ctx.requireStepUp(IMPERSONATION_STEP_UP_MINUTES);
  if (ctx.principal.kind !== 'user') {
    throw new AppError({ status: 403, code: 'forbidden', detail: 'a user session is required' });
  }
  if (!deps.config.TENANCY_IMPERSONATION_ENABLED) {
    throw new AppError({ status: 403, code: 'impersonation_disabled' });
  }
  const row = await loadTenant(ctx.db.read, id);
  expectStatus(row, ['active']);
  const record = toTenantRecord(row);
  const router = await deps.data.tenants.routerFor(record);
  const keys = deps.data.keys;
  const enabled = await readSetting<boolean>(router.read, 'security.impersonation_enabled', keys);
  const roleKey = await readSetting<string>(router.read, 'security.support_access_role', keys);
  if (!enabled || roleKey === 'none') {
    throw new AppError({ status: 403, code: 'impersonation_disabled' });
  }
  const role = await findRoleByKey(router.read, roleKey);
  if (!role) {
    throw new AppError({ status: 409, code: 'impersonation_role_missing', detail: roleKey });
  }
  const tenantMax = await readSetting<number>(
    router.read,
    'security.impersonation_max_minutes',
    keys,
  );
  const minutes = Math.min(deps.config.TENANCY_IMPERSONATION_MAX_MINUTES, tenantMax);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + minutes * 60_000);
  const token = randomToken(32);
  const platformUserId = ctx.principal.id;
  const audit = requestAudit(request);
  const session = await deps.sessions.create({
    tokenHash: sha256(token),
    tenantId: row.id,
    userId: null,
    impersonatorUserId: platformUserId,
    roleKey,
    state: 'active',
    mfaVerifiedAt: now,
    idleExpiresAt: expiresAt,
    absoluteExpiresAt: expiresAt,
    ip: audit.ip,
    userAgent: audit.userAgent,
    reason: body.reason,
  });
  let started;
  try {
    started = await ctx.db.transaction(async (tx) => {
      const inserted = await insertImpersonationRow(tx, {
        platformUserId,
        tenantId: row.id,
        sessionId: session.id,
        roleKey,
        reason: body.reason,
      });
      await ctx.audit({
        action: 'impersonation.start',
        entityType: 'impersonation_session',
        entityId: inserted.id,
        after: { tenantId: row.id, roleKey, reason: body.reason, expiresAt: iso(expiresAt) },
      });
      return inserted;
    });
  } catch (err) {
    await deps.sessions.delete(session.id);
    throw err;
  }
  await auditInTenant(deps, row.id, {
    actorType: 'impersonation',
    actorId: platformUserId,
    impersonatorId: platformUserId,
    action: 'impersonation.start',
    entityType: 'impersonation_session',
    entityId: started.id,
    before: null,
    after: { roleKey, reason: body.reason, expiresAt: iso(expiresAt) },
    ip: audit.ip,
    userAgent: audit.userAgent,
    requestId: audit.requestId,
  });
  setSessionCookie(deps, reply, row.slug, token, expiresAt);
  return {
    id: started.id,
    tenantId: row.id,
    roleKey,
    expiresAt: iso(expiresAt),
    panelUrl: panelUrl(deps.config, record),
  };
}

// --- health (§17.3) --------------------------------------------------------------------------

export async function tenantsHealth(
  deps: TenantsDeps,
  request: FastifyRequest,
): Promise<TenantsHealth> {
  const db = request.ctx.db.read;
  const rows = await listTenantRows(db);
  const entries = await Promise.all(
    rows.map(async (row) => {
      const checkedAt = new Date();
      const base = {
        id: row.id,
        slug: row.slug,
        status: row.status,
        schemaVersion: row.schemaVersion,
        schemaBehind: row.schemaVersion < REQUIRED_TENANT_SCHEMA_VERSION,
        checkedAt: iso(checkedAt),
      };
      if (row.status !== 'active' && row.status !== 'suspended') {
        return { ...base, database: 'skipped' as const, latencyMs: null, error: null };
      }
      try {
        const router = await deps.data.tenants.routerFor(toTenantRecord(row));
        const health = await router.checkHealth();
        const ok = health.primary.status === 'ok';
        return {
          ...base,
          database: ok ? ('ok' as const) : ('error' as const),
          latencyMs: Math.round(health.primary.latencyMs),
          error: ok ? null : (health.primary.detail ?? 'unreachable'),
        };
      } catch (err) {
        const error = err instanceof TenantUnavailableError ? err.reason : 'unreachable';
        deps.log.warn({ err, tenantId: row.id }, 'tenant health check failed');
        return { ...base, database: 'error' as const, latencyMs: null, error };
      }
    }),
  );
  const last = await lastSucceededMigrationAt(db);
  return {
    requiredSchemaVersion: REQUIRED_TENANT_SCHEMA_VERSION,
    tenants: entries,
    lastMigrationAt: last ? iso(last) : null,
  };
}

// --- boot checks (§6.1) ----------------------------------------------------------------------

/**
 * Switching to `single` mode while non-system tenants are `active` is refused at boot: their
 * data would become unreachable silently. Suspend or delete them first (runbook
 * `switch-tenancy-mode`).
 */
export async function assertModeSwitchAllowed(
  config: Pick<MjolnirConfig, 'TENANCY_MODE'>,
  systemDb: Db,
): Promise<void> {
  if (config.TENANCY_MODE !== 'single') return;
  const active = await countActiveNonSystemTenants(systemDb);
  if (active > 0) {
    throw new Error(
      `TENANCY_MODE=single refused: ${active} non-system tenant(s) are active; suspend or delete them first`,
    );
  }
}
