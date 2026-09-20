/**
 * Jobs data access (spec §12.5, §12.6). Tenant tables (`cron_overrides`, `scheduled_tasks`,
 * `tasks`, `cron_runs`) take a `Db` from `ctx.db`; the platform tables (`cron_schedules`,
 * `tenant_cron_state`) take the system router. Nothing here is Postgres-specific.
 */
import { and, asc, desc, eq, inArray, lt, lte, or, sql, type SQL } from 'drizzle-orm';

import type { Db } from '@mjolnir/db';
import { cronSchedules, tenantCronState } from '@mjolnir/db/schema/platform';
import { cronOverrides, cronRuns, scheduledTasks, tasks } from '@mjolnir/db/schema/tenant';
import { upsert } from '@mjolnir/db/sql';
import type { CronRun, ScheduledTask, Task } from '@mjolnir/schemas';

import { iso, isoOrNull } from '../../lib/schemas.js';

export type CronOverrideRow = typeof cronOverrides.$inferSelect;
export type CronScheduleRow = typeof cronSchedules.$inferSelect;
export type CronRunRow = typeof cronRuns.$inferSelect;
export type ScheduledTaskRow = typeof scheduledTasks.$inferSelect;
export type TaskRow = typeof tasks.$inferSelect;
export type TenantCronStateRow = typeof tenantCronState.$inferSelect;

// --- platform layer -------------------------------------------------------------------------

export async function listCronSchedules(db: Db): Promise<CronScheduleRow[]> {
  return db.select().from(cronSchedules).orderBy(asc(cronSchedules.key));
}

export async function findCronSchedule(db: Db, key: string): Promise<CronScheduleRow | null> {
  const [row] = await db.select().from(cronSchedules).where(eq(cronSchedules.key, key)).limit(1);
  return row ?? null;
}

export async function upsertCronSchedule(
  db: Db,
  row: typeof cronSchedules.$inferInsert,
  set: Partial<typeof cronSchedules.$inferInsert>,
): Promise<void> {
  await upsert(db.insert(cronSchedules).values(row), { target: [cronSchedules.key], set });
}

export async function updateCronSchedule(
  db: Db,
  key: string,
  set: Partial<typeof cronSchedules.$inferInsert>,
): Promise<void> {
  await db.update(cronSchedules).set(set).where(eq(cronSchedules.key, key));
}

export async function listTenantCronState(
  db: Db,
  tenantId: string,
): Promise<TenantCronStateRow[]> {
  return db.select().from(tenantCronState).where(eq(tenantCronState.tenantId, tenantId));
}

// --- tenant layer ---------------------------------------------------------------------------

export async function listCronOverrides(db: Db): Promise<CronOverrideRow[]> {
  return db.select().from(cronOverrides);
}

export async function findCronOverride(db: Db, key: string): Promise<CronOverrideRow | null> {
  const [row] = await db.select().from(cronOverrides).where(eq(cronOverrides.key, key)).limit(1);
  return row ?? null;
}

export async function upsertCronOverride(
  db: Db,
  row: typeof cronOverrides.$inferInsert,
): Promise<void> {
  const { key: _key, ...set } = row;
  await upsert(db.insert(cronOverrides).values(row), { target: [cronOverrides.key], set });
}

export async function deleteCronOverride(db: Db, key: string): Promise<void> {
  await db.delete(cronOverrides).where(eq(cronOverrides.key, key));
}

export async function updateCronOverrideNextRun(
  db: Db,
  key: string,
  nextRunAt: Date | null,
): Promise<void> {
  await db.update(cronOverrides).set({ nextRunAt }).where(eq(cronOverrides.key, key));
}

// --- cron runs ------------------------------------------------------------------------------

export function toCronRun(row: CronRunRow): CronRun {
  return {
    id: row.id,
    key: row.key,
    origin: row.origin,
    scheduledFor: iso(row.scheduledFor),
    attempt: row.attempt,
    startedAt: isoOrNull(row.startedAt),
    finishedAt: isoOrNull(row.finishedAt),
    status: row.status,
    error: row.error,
    workerId: row.workerId,
  };
}

export async function insertCronRun(db: Db, row: typeof cronRuns.$inferInsert): Promise<void> {
  await db.insert(cronRuns).values(row);
}

export async function findCronRun(db: Db, id: string): Promise<CronRunRow | null> {
  const [row] = await db.select().from(cronRuns).where(eq(cronRuns.id, id)).limit(1);
  return row ?? null;
}

export async function setCronRunJobId(db: Db, id: string, jobId: string): Promise<void> {
  await db.update(cronRuns).set({ jobId }).where(eq(cronRuns.id, id));
}

export interface CronRunPage {
  limit: number;
  after?: { scheduledFor: Date; id: string };
}

/** Runs of `key`, newest first; returns `limit + 1` rows so the caller knows whether more exist. */
export async function listCronRuns(db: Db, key: string, page: CronRunPage): Promise<CronRunRow[]> {
  const conditions = [eq(cronRuns.key, key)];
  if (page.after) {
    conditions.push(
      or(
        lt(cronRuns.scheduledFor, page.after.scheduledFor),
        and(eq(cronRuns.scheduledFor, page.after.scheduledFor), lt(cronRuns.id, page.after.id)),
      ) as SQL,
    );
  }
  return db
    .select()
    .from(cronRuns)
    .where(and(...conditions))
    .orderBy(desc(cronRuns.scheduledFor), desc(cronRuns.id))
    .limit(page.limit + 1);
}

/** Latest run per key, for the `lastStatus` of platform crons (system tenant database). */
export async function latestCronRunsByKey(
  db: Db,
  keys: string[],
): Promise<Map<string, CronRunRow>> {
  const result = new Map<string, CronRunRow>();
  if (keys.length === 0) return result;
  const rows = await db
    .select()
    .from(cronRuns)
    .where(inArray(cronRuns.key, keys))
    .orderBy(desc(cronRuns.scheduledFor), desc(cronRuns.id))
    .limit(keys.length * 5);
  for (const row of rows) if (!result.has(row.key)) result.set(row.key, row);
  return result;
}

export async function deleteCronRunsBefore(db: Db, cutoff: Date): Promise<number> {
  const rows = await db
    .select({ id: cronRuns.id })
    .from(cronRuns)
    .where(lt(cronRuns.scheduledFor, cutoff));
  if (rows.length === 0) return 0;
  await db.delete(cronRuns).where(lt(cronRuns.scheduledFor, cutoff));
  return rows.length;
}

// --- scheduled tasks ------------------------------------------------------------------------

export function toScheduledTask(row: ScheduledTaskRow): ScheduledTask {
  return {
    id: row.id,
    name: row.name,
    taskKey: row.taskKey,
    params: row.params,
    schedule: row.schedule,
    timezone: row.timezone,
    enabled: row.enabled,
    nextRunAt: isoOrNull(row.nextRunAt),
    lastRunAt: isoOrNull(row.lastRunAt),
    lastStatus: row.lastStatus,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export async function listScheduledTasks(db: Db): Promise<ScheduledTaskRow[]> {
  return db.select().from(scheduledTasks).orderBy(asc(scheduledTasks.createdAt), asc(scheduledTasks.id));
}

export async function countScheduledTasks(db: Db): Promise<number> {
  const [row] = await db.select({ count: sql<number>`count(*)` }).from(scheduledTasks);
  return Number(row?.count ?? 0);
}

export async function findScheduledTask(db: Db, id: string): Promise<ScheduledTaskRow | null> {
  const [row] = await db.select().from(scheduledTasks).where(eq(scheduledTasks.id, id)).limit(1);
  return row ?? null;
}

export async function insertScheduledTask(
  db: Db,
  row: typeof scheduledTasks.$inferInsert,
): Promise<void> {
  await db.insert(scheduledTasks).values(row);
}

export async function updateScheduledTask(
  db: Db,
  id: string,
  set: Partial<typeof scheduledTasks.$inferInsert>,
): Promise<void> {
  await db.update(scheduledTasks).set(set).where(eq(scheduledTasks.id, id));
}

export async function deleteScheduledTask(db: Db, id: string): Promise<void> {
  await db.delete(scheduledTasks).where(eq(scheduledTasks.id, id));
}

/** Enabled routines whose `next_run_at` is due. */
export async function listDueScheduledTasks(db: Db, now: Date): Promise<ScheduledTaskRow[]> {
  return db
    .select()
    .from(scheduledTasks)
    .where(and(eq(scheduledTasks.enabled, true), lte(scheduledTasks.nextRunAt, now)))
    .orderBy(asc(scheduledTasks.nextRunAt));
}

// --- tasks ----------------------------------------------------------------------------------

export function toTask(row: TaskRow): Task {
  return {
    id: row.id,
    taskKey: row.taskKey,
    name: row.name,
    params: row.params,
    origin: row.origin,
    scheduledTaskId: row.scheduledTaskId,
    status: row.status,
    attempts: row.attempts,
    progress: row.progress,
    progressMessage: row.progressMessage,
    result: row.result ?? null,
    resultFileId: row.resultFileId,
    error: row.error,
    requestedBy: row.requestedBy,
    queuedAt: iso(row.queuedAt),
    startedAt: isoOrNull(row.startedAt),
    finishedAt: isoOrNull(row.finishedAt),
  };
}

export async function insertTask(db: Db, row: typeof tasks.$inferInsert): Promise<void> {
  await db.insert(tasks).values(row);
}

export async function findTask(db: Db, id: string): Promise<TaskRow | null> {
  const [row] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
  return row ?? null;
}

export async function updateTask(
  db: Db,
  id: string,
  set: Partial<typeof tasks.$inferInsert>,
): Promise<void> {
  await db.update(tasks).set(set).where(eq(tasks.id, id));
}

export interface TaskFilters {
  taskKeys: string[];
  status?: TaskRow['status'];
  taskKey?: string;
}

export interface TaskPage {
  limit: number;
  after?: { queuedAt: Date; id: string };
}

/** Tasks the caller may see, newest first; `limit + 1` rows. */
export async function listTasks(db: Db, filters: TaskFilters, page: TaskPage): Promise<TaskRow[]> {
  if (filters.taskKeys.length === 0) return [];
  const conditions = [inArray(tasks.taskKey, filters.taskKeys)];
  if (filters.status) conditions.push(eq(tasks.status, filters.status));
  if (filters.taskKey) conditions.push(eq(tasks.taskKey, filters.taskKey));
  if (page.after) {
    conditions.push(
      or(
        lt(tasks.queuedAt, page.after.queuedAt),
        and(eq(tasks.queuedAt, page.after.queuedAt), lt(tasks.id, page.after.id)),
      ) as SQL,
    );
  }
  return db
    .select()
    .from(tasks)
    .where(and(...conditions))
    .orderBy(desc(tasks.queuedAt), desc(tasks.id))
    .limit(page.limit + 1);
}

/** Finished tasks (any terminal status) older than `cutoff`, for the history cleanup. */
export async function listFinishedTasksBefore(db: Db, cutoff: Date, limit = 500): Promise<TaskRow[]> {
  return db
    .select()
    .from(tasks)
    .where(
      and(
        inArray(tasks.status, ['succeeded', 'failed', 'cancelled']),
        lt(tasks.queuedAt, cutoff),
      ),
    )
    .orderBy(asc(tasks.queuedAt))
    .limit(limit);
}

export async function deleteTasks(db: Db, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.delete(tasks).where(inArray(tasks.id, ids));
}
