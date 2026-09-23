/**
 * Registry access of the tenants module (spec §6.5, §7.6). Every function takes the system
 * database (`ctx.db` of the system tenant or `data.system`); tenant databases are never touched
 * here. `tenants` rows carry the encrypted DSNs, which never leave the data layer: `toTenant`
 * exposes only whether a replica is configured.
 */
import { and, desc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';

import { type Db, newId } from '@mjolnir/db';
import { impersonationSessions, tenantMigrationRuns, tenants } from '@mjolnir/db/schema/platform';
import type {
  ImpersonationSession,
  Tenant,
  TenantMigrationRun,
  TenantStatus,
} from '@mjolnir/schemas';

import { iso, isoOrNull } from '../../lib/schemas.js';

export type TenantRow = typeof tenants.$inferSelect;
export type MigrationRunRow = typeof tenantMigrationRuns.$inferSelect;
export type ImpersonationRow = typeof impersonationSessions.$inferSelect;

export function toTenant(row: TenantRow): Tenant {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    status: row.status,
    dbMode: row.dbMode,
    schemaVersion: row.schemaVersion,
    defaultLocale: row.defaultLocale,
    isSystem: row.isSystem,
    createdAt: iso(row.createdAt),
    suspendedAt: isoOrNull(row.suspendedAt),
    deletedAt: isoOrNull(row.deletedAt),
  };
}

export function toMigrationRun(row: MigrationRunRow): TenantMigrationRun {
  return {
    id: row.id,
    tenantId: row.tenantId,
    kind: row.kind,
    step: row.step,
    fromVersion: row.fromVersion,
    toVersion: row.toVersion,
    status: row.status,
    error: row.error,
    startedAt: iso(row.startedAt),
    finishedAt: isoOrNull(row.finishedAt),
  };
}

export function toImpersonation(row: ImpersonationRow): ImpersonationSession {
  return {
    id: row.id,
    platformUserId: row.platformUserId,
    tenantId: row.tenantId,
    sessionId: row.sessionId,
    roleKey: row.roleKey,
    reason: row.reason,
    startedAt: iso(row.startedAt),
    endedAt: isoOrNull(row.endedAt),
    endReason: row.endReason,
  };
}

export interface TenantFilter {
  status?: TenantStatus | undefined;
  q?: string | undefined;
}

/** Non-system tenants, newest first; `deleted` ones only when asked for explicitly. */
export async function listTenantRows(db: Db, filter: TenantFilter = {}): Promise<TenantRow[]> {
  const conditions = [eq(tenants.isSystem, false)];
  if (filter.status) conditions.push(eq(tenants.status, filter.status));
  else conditions.push(sql`${tenants.status} <> 'deleted'`);
  if (filter.q) {
    const needle = `%${filter.q.toLowerCase()}%`;
    const match = or(
      sql`lower(${tenants.slug}) like ${needle}`,
      sql`lower(${tenants.name}) like ${needle}`,
    );
    if (match) conditions.push(match);
  }
  return db
    .select()
    .from(tenants)
    .where(and(...conditions))
    .orderBy(desc(tenants.createdAt));
}

export async function findTenantRowById(db: Db, id: string): Promise<TenantRow | null> {
  const [row] = await db.select().from(tenants).where(eq(tenants.id, id)).limit(1);
  return row ?? null;
}

export async function findTenantRowBySlug(db: Db, slug: string): Promise<TenantRow | null> {
  const [row] = await db.select().from(tenants).where(eq(tenants.slug, slug)).limit(1);
  return row ?? null;
}

export async function insertTenantRow(
  db: Db,
  row: Pick<
    TenantRow,
    | 'id'
    | 'slug'
    | 'name'
    | 'dbMode'
    | 'defaultLocale'
    | 'dbUrlEnc'
    | 'dbReadonlyUrlEnc'
    | 'ownerEmail'
  >,
): Promise<TenantRow> {
  const full: TenantRow = {
    ...row,
    status: 'provisioning',
    schemaVersion: 0,
    isSystem: false,
    createdAt: new Date(),
    suspendedAt: null,
    deletedAt: null,
  };
  await db.insert(tenants).values(full);
  return full;
}

export type TenantPatch = Partial<
  Pick<
    TenantRow,
    | 'name'
    | 'defaultLocale'
    | 'status'
    | 'dbUrlEnc'
    | 'dbReadonlyUrlEnc'
    | 'schemaVersion'
    | 'ownerEmail'
    | 'suspendedAt'
    | 'deletedAt'
  >
>;

export async function updateTenantRow(db: Db, id: string, patch: TenantPatch): Promise<void> {
  await db.update(tenants).set(patch).where(eq(tenants.id, id));
}

/** Tenants whose non-`active` status has lasted past `before` (used by the purge cron). */
export async function listTenantsDeletedBefore(db: Db, before: Date): Promise<TenantRow[]> {
  return db
    .select()
    .from(tenants)
    .where(and(eq(tenants.status, 'deleting'), lt(tenants.deletedAt, before)));
}

export async function countActiveNonSystemTenants(db: Db): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(tenants)
    .where(and(eq(tenants.isSystem, false), eq(tenants.status, 'active')));
  return Number(row?.count ?? 0);
}

// --- migration runs -------------------------------------------------------------------------

export async function listMigrationRuns(
  db: Db,
  tenantId: string,
  limit = 20,
): Promise<MigrationRunRow[]> {
  return (
    db
      .select()
      .from(tenantMigrationRuns)
      .where(eq(tenantMigrationRuns.tenantId, tenantId))
      // `id` is a UUIDv7, monotonic with `startedAt`; it breaks ties deterministically when two
      // runs start within the same millisecond (observed: Postgres and MariaDB order such ties
      // differently on `startedAt` alone).
      .orderBy(desc(tenantMigrationRuns.startedAt), desc(tenantMigrationRuns.id))
      .limit(limit)
  );
}

export async function latestRunOfKind(
  db: Db,
  tenantId: string,
  kind: MigrationRunRow['kind'],
): Promise<MigrationRunRow | null> {
  const [row] = await db
    .select()
    .from(tenantMigrationRuns)
    .where(and(eq(tenantMigrationRuns.tenantId, tenantId), eq(tenantMigrationRuns.kind, kind)))
    .orderBy(desc(tenantMigrationRuns.startedAt), desc(tenantMigrationRuns.id))
    .limit(1);
  return row ?? null;
}

export async function insertMigrationRun(
  db: Db,
  row: Pick<MigrationRunRow, 'tenantId' | 'kind' | 'step' | 'fromVersion' | 'toVersion'>,
): Promise<MigrationRunRow> {
  const full: MigrationRunRow = {
    id: newId(),
    ...row,
    status: 'running',
    error: null,
    startedAt: new Date(),
    finishedAt: null,
  };
  await db.insert(tenantMigrationRuns).values(full);
  return full;
}

export async function updateMigrationRun(
  db: Db,
  id: string,
  patch: Partial<Pick<MigrationRunRow, 'step' | 'status' | 'error' | 'toVersion' | 'finishedAt'>>,
): Promise<void> {
  await db.update(tenantMigrationRuns).set(patch).where(eq(tenantMigrationRuns.id, id));
}

export async function lastSucceededMigrationAt(db: Db): Promise<Date | null> {
  const [row] = await db
    .select({ finishedAt: tenantMigrationRuns.finishedAt })
    .from(tenantMigrationRuns)
    .where(
      and(
        inArray(tenantMigrationRuns.kind, ['migrate', 'provision']),
        eq(tenantMigrationRuns.status, 'succeeded'),
      ),
    )
    .orderBy(desc(tenantMigrationRuns.finishedAt), desc(tenantMigrationRuns.id))
    .limit(1);
  return row?.finishedAt ?? null;
}

// --- impersonation ----------------------------------------------------------------------------

export async function insertImpersonationRow(
  db: Db,
  row: Pick<ImpersonationRow, 'platformUserId' | 'tenantId' | 'sessionId' | 'roleKey' | 'reason'>,
): Promise<ImpersonationRow> {
  const full: ImpersonationRow = {
    id: newId(),
    ...row,
    startedAt: new Date(),
    endedAt: null,
    endReason: null,
  };
  await db.insert(impersonationSessions).values(full);
  return full;
}

export async function listOpenImpersonations(
  db: Db,
  tenantId?: string,
): Promise<ImpersonationRow[]> {
  const conditions = [isNull(impersonationSessions.endedAt)];
  if (tenantId) conditions.push(eq(impersonationSessions.tenantId, tenantId));
  return db
    .select()
    .from(impersonationSessions)
    .where(and(...conditions))
    .orderBy(desc(impersonationSessions.startedAt));
}
