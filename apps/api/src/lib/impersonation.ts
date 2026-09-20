/**
 * Impersonation sessions (spec §6.6). A platform admin acts inside a tenant with a user-less
 * session (`sessions.user_id = null`, `role_key` = the tenant's support role); the system DB keeps
 * the `impersonation_sessions` record. `endImpersonation` closes records from every path that
 * can end one: logout, expiry, tenant suspension, the tenant disabling impersonation, and the
 * daily sweep. Every end writes `impersonation.end` in both audit logs, like the start did.
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { Logger } from 'pino';

import { TenantUnavailableError } from '@mjolnir/db';
import { impersonationSessions } from '@mjolnir/db/schema/platform';

import type { DataLayer } from '../db.js';
import { insertAuditEntry, type AuditRow } from '../modules/audit/repository.js';
import type { SessionStore } from '../stores/session-store.js';

export type ImpersonationEndReason =
  | 'logout'
  | 'expired'
  | 'tenant_suspended'
  | 'tenant_deleted'
  | 'disabled_by_tenant'
  | 'role_missing';

export interface ImpersonationDeps {
  data: Pick<DataLayer, 'system' | 'tenants'>;
  sessions: SessionStore;
  log: Logger;
}

export type ImpersonationFilter = { sessionId: string } | { tenantId: string };

export interface ImpersonationAudit {
  requestId: string | null;
  ip: string | null;
  userAgent: string | null;
}

const NO_REQUEST: ImpersonationAudit = { requestId: null, ip: null, userAgent: null };

/**
 * Closes the open impersonation records matching `filter`: marks them ended, deletes their
 * sessions and audits `impersonation.end` in the system DB and, when the tenant database is
 * reachable, in the tenant's `audit_log`. Returns how many records were closed.
 */
export async function endImpersonation(
  deps: ImpersonationDeps,
  filter: ImpersonationFilter,
  endReason: ImpersonationEndReason,
  request: ImpersonationAudit = NO_REQUEST,
): Promise<number> {
  const where =
    'sessionId' in filter
      ? eq(impersonationSessions.sessionId, filter.sessionId)
      : eq(impersonationSessions.tenantId, filter.tenantId);
  const open = await deps.data.system.write
    .select()
    .from(impersonationSessions)
    .where(and(where, isNull(impersonationSessions.endedAt)));
  const endedAt = new Date();
  for (const record of open) {
    await deps.data.system.transaction(async (tx) => {
      await tx
        .update(impersonationSessions)
        .set({ endedAt, endReason })
        .where(eq(impersonationSessions.id, record.id));
      await insertAuditEntry(tx, endEntry(record, endReason, request));
    });
    await deps.sessions.delete(record.sessionId);
    await auditInTenant(deps, record.tenantId, endEntry(record, endReason, request));
  }
  return open.length;
}

function endEntry(
  record: typeof impersonationSessions.$inferSelect,
  endReason: ImpersonationEndReason,
  request: ImpersonationAudit,
): AuditRow {
  return {
    actorType: 'impersonation',
    actorId: record.platformUserId,
    impersonatorId: record.platformUserId,
    action: 'impersonation.end',
    entityType: 'impersonation_session',
    entityId: record.id,
    before: null,
    after: { tenantId: record.tenantId, roleKey: record.roleKey, endReason },
    ip: request.ip,
    userAgent: request.userAgent,
    requestId: request.requestId,
  };
}

/** The tenant-side copy of an impersonation audit entry; skipped when the tenant DB is gone. */
export async function auditInTenant(
  deps: Pick<ImpersonationDeps, 'data' | 'log'>,
  tenantId: string,
  entry: AuditRow,
): Promise<void> {
  try {
    const tenant = await deps.data.tenants.resolve({ id: tenantId });
    if (!tenant) return;
    const router = await deps.data.tenants.routerFor(tenant);
    await insertAuditEntry(router.write, entry);
  } catch (err) {
    if (err instanceof TenantUnavailableError) {
      deps.log.warn({ err, tenantId }, 'impersonation audit skipped: tenant database unavailable');
      return;
    }
    throw err;
  }
}
