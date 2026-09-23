/**
 * Worker scheduler (spec §12.6): the only thing that turns cron configuration into queued
 * jobs. Every worker ticks every minute under `LockProvider.withLock('scheduler')`; one holder
 * runs the tick. A tick reads the system database and the cache: due platform crons are
 * enqueued for the system tenant, due tenant-layer crons fan out to every active tenant that
 * does not exclude them or run its own schedule, and tenant-owned entries (custom overrides,
 * routines) come from the per-tenant cache summary `mj:<tenantId>:scheduler`, so a tenant
 * database is opened only when that summary is missing or one of its entries is due.
 *
 * Catch-up: an overdue entry runs once with the missed slot as `scheduledFor` and its
 * `next_run_at` jumps to the next future occurrence; missed slots are never replayed. Tenants
 * that are not `active` get no fan-out and their summaries are ignored (`recomputeForward`
 * restores them without a burst).
 */
import { newId, type Db, type TenantRecord } from '@mjolnir/db';

import type { JobRuntime, JobServices } from './runtime.js';
import type { RequestContext } from '../lib/context.js';
import { CRON_JOB, type CronDefinition, type CronJobPayload } from '../lib/jobs-registry.js';
import { nextRun } from '../lib/schedule.js';
import { iso } from '../lib/schemas.js';
import { listActiveTenants } from '../lib/tenant-registry.js';
import * as repo from '../modules/jobs/repository.js';
import {
  DEFAULT_TIMEZONE,
  effectiveCron,
  enqueueTask,
  SCHEDULER_CACHE_KEY,
} from '../modules/jobs/service.js';
import { prefixedCacheStore, tenantCachePrefix } from '../stores/cache-store.js';

export const SCHEDULER_LOCK = 'scheduler';
export const TICK_INTERVAL_MS = 60_000;
export const LOCK_TTL_MS = 55_000;
/** The summary is rebuilt on every write anyway; the TTL only bounds a stale process. */
export const SUMMARY_TTL_SECONDS = 3_600;

/** Cache entry `mj:<tenantId>:scheduler` (spec §12.6). */
export interface TenantSchedulerSummary {
  /** Cron keys the tenant excluded. */
  excluded: string[];
  /** Crons the tenant runs on its own schedule. */
  custom: { key: string; nextRunAt: string | null }[];
  /** Enabled routines. */
  routines: { id: string; nextRunAt: string | null }[];
  /** Earliest `nextRunAt` above, or `null` when the tenant owns nothing due. */
  nextDue: string | null;
}

export interface TickResult {
  /** Entries whose `next_run_at` had passed. */
  due: number;
  /** Jobs handed to the queue (fan-out counts one per tenant). */
  enqueued: number;
  /** Active tenants considered. */
  tenants: number;
  /** Tenant databases opened. */
  opened: number;
  durationMs: number;
}

export interface Scheduler {
  /** Aligns `cron_schedules` with the code (spec §12.6); run once at boot. */
  reconcile(): Promise<void>;
  /** One tick; `undefined` when another process holds the lock. */
  tick(): Promise<TickResult | undefined>;
  start(): void;
  stop(): Promise<void>;
}

export interface SchedulerOptions {
  services: JobServices;
  runtime: JobRuntime;
  intervalMs?: number;
  lockTtlMs?: number;
  /** Injected clock for tests. */
  now?: () => Date;
}

function codeTimezone(definition: CronDefinition): string {
  return definition.timezone ?? DEFAULT_TIMEZONE;
}

function earliest(dates: (string | null)[]): string | null {
  let min: string | null = null;
  for (const value of dates) {
    if (value && (!min || value < min)) min = value;
  }
  return min;
}

/**
 * Recomputes every tenant-owned `next_run_at` forward from `now` (custom overrides and
 * enabled routines). Used on tenant restore (spec §6.5) so a suspension never ends in a burst.
 */
export async function recomputeForward(db: Db, now: Date): Promise<void> {
  for (const override of await repo.listCronOverrides(db)) {
    if (!override.schedule || !override.enabled) continue;
    const timezone = override.timezone ?? DEFAULT_TIMEZONE;
    await repo.updateCronOverrideNextRun(
      db,
      override.key,
      nextRun(override.schedule, timezone, now),
    );
  }
  for (const routine of await repo.listScheduledTasks(db)) {
    if (!routine.enabled) continue;
    await repo.updateScheduledTask(db, routine.id, {
      nextRunAt: nextRun(routine.schedule, routine.timezone, now),
    });
  }
}

export function createScheduler(options: SchedulerOptions): Scheduler {
  const { services, runtime } = options;
  const { data, stores, registry } = services;
  const log = services.log.child({ component: 'scheduler' });
  const intervalMs = options.intervalMs ?? TICK_INTERVAL_MS;
  const lockTtlMs = options.lockTtlMs ?? LOCK_TTL_MS;
  const now = options.now ?? (() => new Date());
  let timer: NodeJS.Timeout | undefined;
  let inFlight: Promise<unknown> = Promise.resolve();
  let stopped = false;

  const summaryCache = (tenantId: string) =>
    prefixedCacheStore(stores.cache, tenantCachePrefix(tenantId));

  const enqueueCron = async (
    definition: CronDefinition,
    tenantId: string,
    scheduledFor: Date,
  ): Promise<void> => {
    const payload: CronJobPayload = {
      key: definition.key,
      scheduledFor: iso(scheduledFor),
      origin: 'schedule',
      runId: newId(),
    };
    await stores.queue.enqueue(
      definition.queue,
      { name: CRON_JOB, tenantId, payload, actor: { actorType: 'system' } },
      // Two schedulers racing on the same slot (a lock that expired mid-tick) enqueue it once.
      { singletonKey: `cron:${tenantId}:${definition.key}:${payload.scheduledFor}` },
    );
  };

  /** The platform layer of a tenant cron (spec §12.6 layer b). */
  const platformLayer = (definition: CronDefinition, row: repo.CronScheduleRow | null) =>
    effectiveCron(definition, row, null, DEFAULT_TIMEZONE);

  const reconcile: Scheduler['reconcile'] = async () => {
    const at = now();
    const rows = new Map(
      (await repo.listCronSchedules(data.system.read)).map((row) => [row.key, row]),
    );
    for (const definition of registry.crons.values()) {
      const row = rows.get(definition.key);
      const timezone = codeTimezone(definition);
      if (!row) {
        await repo.upsertCronSchedule(
          data.system.write,
          {
            key: definition.key,
            scope: definition.scope,
            enabled: true,
            schedule: null,
            timezone,
            tenantAdjustable: definition.tenantAdjustable,
            orphaned: false,
            nextRunAt: nextRun(definition.schedule, timezone, at),
            updatedAt: at,
          },
          { scope: definition.scope, orphaned: false },
        );
        continue;
      }
      const set: Partial<typeof row> = {};
      if (row.scope !== definition.scope) set.scope = definition.scope;
      if (row.orphaned) set.orphaned = false;
      if (!definition.configurable) {
        // Frozen crons: the code values win over whatever the platform stored.
        if (!row.enabled) set.enabled = true;
        if (row.schedule !== null) set.schedule = null;
        if (row.timezone !== timezone) set.timezone = timezone;
      }
      if (!definition.tenantAdjustable && row.tenantAdjustable) set.tenantAdjustable = false;
      const enabled = set.enabled ?? row.enabled;
      if (enabled && row.nextRunAt === null) {
        const layer = platformLayer(definition, { ...row, ...set });
        set.nextRunAt = nextRun(layer.schedule, layer.timezone, at);
      }
      if (Object.keys(set).length > 0) {
        await repo.updateCronSchedule(data.system.write, definition.key, { ...set, updatedAt: at });
      }
    }
    for (const row of rows.values()) {
      if (!registry.crons.has(row.key) && !row.orphaned) {
        await repo.updateCronSchedule(data.system.write, row.key, {
          orphaned: true,
          updatedAt: at,
        });
        log.warn({ key: row.key }, 'cron no longer registered; marked orphaned');
      }
    }
  };

  interface DueCron {
    definition: CronDefinition;
    scheduledFor: Date;
  }

  /** Enabled, registered, not orphaned crons of `scope` whose `next_run_at` has passed; advances them. */
  const duePlatformRows = async (
    rows: repo.CronScheduleRow[],
    scope: CronDefinition['scope'],
    at: Date,
  ): Promise<DueCron[]> => {
    const due: DueCron[] = [];
    for (const row of rows) {
      const definition = registry.cron(row.key);
      if (!definition || definition.scope !== scope || row.orphaned || !row.enabled) continue;
      const layer = platformLayer(definition, row);
      if (row.nextRunAt === null) {
        await repo.updateCronSchedule(data.system.write, row.key, {
          nextRunAt: nextRun(layer.schedule, layer.timezone, at),
        });
        continue;
      }
      if (row.nextRunAt.getTime() > at.getTime()) continue;
      due.push({ definition, scheduledFor: row.nextRunAt });
      // Catch-up runs once: the next slot is computed from now, not from the missed one.
      await repo.updateCronSchedule(data.system.write, row.key, {
        nextRunAt: nextRun(layer.schedule, layer.timezone, at),
      });
    }
    return due;
  };

  /** Rebuilds the tenant summary from its database and runs whatever is due meanwhile. */
  const refreshTenant = async (
    tenant: TenantRecord,
    at: Date,
    counters: TickResult,
  ): Promise<TenantSchedulerSummary> => {
    const ctx: RequestContext = await runtime.contextFor(tenant, {
      requestId: `scheduler:${newId()}`,
    });
    counters.opened += 1;
    const tenantTz =
      (await ctx.settings.get<string | null>('general.timezone')) ?? DEFAULT_TIMEZONE;
    const excluded: string[] = [];
    const custom: TenantSchedulerSummary['custom'] = [];
    for (const override of await repo.listCronOverrides(ctx.db.read)) {
      const definition = registry.cron(override.key);
      if (!definition || definition.scope !== 'tenant') continue;
      if (!override.enabled) {
        excluded.push(override.key);
        continue;
      }
      if (!override.schedule) continue;
      const timezone = override.timezone ?? tenantTz;
      let nextRunAt = override.nextRunAt;
      if (nextRunAt && nextRunAt.getTime() <= at.getTime()) {
        counters.due += 1;
        await enqueueCron(definition, tenant.id, nextRunAt);
        counters.enqueued += 1;
        nextRunAt = null;
      }
      if (nextRunAt === null) {
        nextRunAt = nextRun(override.schedule, timezone, at);
        await repo.updateCronOverrideNextRun(ctx.db.write, override.key, nextRunAt);
      }
      custom.push({ key: override.key, nextRunAt: nextRunAt ? iso(nextRunAt) : null });
    }
    const routines: TenantSchedulerSummary['routines'] = [];
    for (const routine of await repo.listScheduledTasks(ctx.db.read)) {
      if (!routine.enabled) continue;
      let nextRunAt = routine.nextRunAt;
      if (nextRunAt && nextRunAt.getTime() <= at.getTime()) {
        counters.due += 1;
        if (registry.task(routine.taskKey)) {
          await enqueueTask(
            ctx,
            { registry, stores },
            {
              taskKey: routine.taskKey,
              name: routine.name,
              params: routine.params,
              origin: 'schedule',
              scheduledTaskId: routine.id,
              requestedBy: null,
            },
          );
          counters.enqueued += 1;
        } else {
          ctx.log.warn(
            { scheduledTaskId: routine.id, taskKey: routine.taskKey },
            'routine skipped: task type not registered',
          );
        }
        nextRunAt = null;
      }
      if (nextRunAt === null) {
        nextRunAt = nextRun(routine.schedule, routine.timezone, at);
        await repo.updateScheduledTask(ctx.db.write, routine.id, { nextRunAt });
      }
      routines.push({ id: routine.id, nextRunAt: nextRunAt ? iso(nextRunAt) : null });
    }
    const summary: TenantSchedulerSummary = {
      excluded,
      custom,
      routines,
      nextDue: earliest([...custom.map((c) => c.nextRunAt), ...routines.map((r) => r.nextRunAt)]),
    };
    await summaryCache(tenant.id).set(SCHEDULER_CACHE_KEY, summary, SUMMARY_TTL_SECONDS);
    return summary;
  };

  const runTick = async (): Promise<TickResult> => {
    const at = now();
    const started = Date.now();
    const counters: TickResult = { due: 0, enqueued: 0, tenants: 0, opened: 0, durationMs: 0 };
    const rows = await repo.listCronSchedules(data.system.read);
    const systemTenant = await data.tenants.systemTenant();

    // (1) Platform crons run once, under the system tenant.
    const platformDue = await duePlatformRows(rows, 'platform', at);
    for (const { definition, scheduledFor } of platformDue) {
      counters.due += 1;
      await enqueueCron(definition, systemTenant.id, scheduledFor);
      counters.enqueued += 1;
    }

    // (2) Tenant-layer crons fan out to every active tenant.
    const tenantDue = await duePlatformRows(rows, 'tenant', at);
    counters.due += tenantDue.length;
    const tenants = await listActiveTenants({ data, stores });
    counters.tenants = tenants.length;
    for (const tenant of tenants) {
      // (3) Tenant-owned entries come from the cache; the database only when something is due.
      let summary = await summaryCache(tenant.id).get<TenantSchedulerSummary>(SCHEDULER_CACHE_KEY);
      if (!summary || (summary.nextDue !== null && summary.nextDue <= iso(at))) {
        try {
          summary = await refreshTenant(tenant, at, counters);
        } catch (err) {
          // One unreachable tenant must not stall the others; the next tick retries it.
          log.error({ err, tenantId: tenant.id }, 'scheduler could not refresh tenant');
          continue;
        }
      }
      const custom = new Set(summary.custom.map((entry) => entry.key));
      const excluded = new Set(summary.excluded);
      for (const { definition, scheduledFor } of tenantDue) {
        if (excluded.has(definition.key) || custom.has(definition.key)) continue;
        await enqueueCron(definition, tenant.id, scheduledFor);
        counters.enqueued += 1;
      }
    }
    counters.durationMs = Date.now() - started;
    return counters;
  };

  const tick: Scheduler['tick'] = async () => {
    const result = await stores.locks.withLock(SCHEDULER_LOCK, lockTtlMs, runTick);
    if (result) {
      const level = result.enqueued > 0 ? 'info' : 'debug';
      log[level](result, 'scheduler tick');
    }
    return result;
  };

  return {
    reconcile,
    tick,
    start() {
      if (timer) return;
      stopped = false;
      const run = () => {
        if (stopped) return;
        inFlight = tick().catch((err: unknown) => {
          log.error({ err }, 'scheduler tick failed');
        });
      };
      timer = setInterval(run, intervalMs);
      run();
    },
    async stop() {
      stopped = true;
      if (timer) clearInterval(timer);
      timer = undefined;
      await inFlight;
    },
  };
}
