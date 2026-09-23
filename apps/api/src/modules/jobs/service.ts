/**
 * Jobs, crons, routines and tasks (spec §12.5–§12.7). Cron configuration is three layers: the
 * code definition, the platform row (`cron_schedules`, system DB) and the tenant override
 * (`cron_overrides`, tenant DB). `effectiveCron` resolves them; the scheduler
 * (`jobs/scheduler.ts`) enqueues from the same resolution. Mutations audit in their transaction
 * and enqueue only after commit: the memory queue runs handlers inline and a job must never see
 * an uncommitted row.
 */
import { Value } from '@sinclair/typebox/value';

import type { MjolnirConfig } from '@mjolnir/config';
import { newId } from '@mjolnir/db';
import type {
  CronOverrideBody,
  CronPreview,
  CronRun,
  CronSummary,
  CreateScheduledTaskBody,
  JobsOverview,
  RunTaskBody,
  ScheduledTask,
  Task,
  TaskType,
  UpdateScheduledTaskBody,
} from '@mjolnir/schemas';

import * as repo from './repository.js';
import type { CronPreviewBody, TaskListQuery } from './schemas.js';
import type { DataLayer } from '../../db.js';
import { topics } from '../../jobs/runtime.js';
import type { RequestContext } from '../../lib/context.js';
import { cursorCodec, type CursorCodec } from '../../lib/cursor.js';
import {
  CRON_JOB,
  TASK_JOB,
  jobActorOf,
  type CronDefinition,
  type CronJobPayload,
  type JobsRegistry,
  type TaskDefinition,
  type TaskJobPayload,
} from '../../lib/jobs-registry.js';
import { AppError } from '../../lib/problem.js';
import {
  assertSchedule,
  assertTenantSchedule,
  minIntervalMinutes,
  nextRun,
  nextRuns,
  ScheduleValidationError,
} from '../../lib/schedule.js';
import { iso, isoOrNull } from '../../lib/schemas.js';
import {
  readSetting,
  SETTINGS_CACHE_SECONDS,
  settingCacheKey,
  validateAgainst,
} from '../../lib/settings.js';
import type { Stores } from '../../stores/index.js';
import { DEFAULT_MAX_ATTEMPTS } from '../../stores/job-queue.js';
import type { FileUrl } from '../files/schemas.js';
import { fileTokenCodec, urlFor, type FileTokenCodec } from '../files/service.js';

export interface JobsDeps {
  config: MjolnirConfig;
  data: DataLayer;
  registry: JobsRegistry;
  stores: Stores;
  tokens: FileTokenCodec;
}

export function createJobsDeps(options: {
  config: MjolnirConfig;
  data: DataLayer;
  registry: JobsRegistry;
  stores: Stores;
}): JobsDeps {
  return { ...options, tokens: fileTokenCodec(options.config.SECURITY_STATE_SECRET) };
}

export const DEFAULT_TIMEZONE = 'UTC';
/** Preview length of `POST /v1/crons/preview`. */
export const PREVIEW_RUNS = 5;
/** Cache key (under the tenant prefix) of the scheduler's per-tenant summary; cleared on every change. */
export const SCHEDULER_CACHE_KEY = 'scheduler';

// --- platform settings ----------------------------------------------------------------------

/** A platform-scoped setting from the system database, cached like tenant settings (spec §11.4). */
export async function platformSetting<T>(
  deps: Pick<JobsDeps, 'data' | 'stores'>,
  key: string,
): Promise<T> {
  const system = await deps.data.tenants.systemTenant();
  return deps.stores.cache.getOrSet<T>(
    settingCacheKey(system.id, key),
    SETTINGS_CACHE_SECONDS,
    () => readSetting<T>(deps.data.system.read, key, deps.data.keys),
  );
}

async function tenantTimezone(ctx: RequestContext): Promise<string> {
  return (await ctx.settings.get<string | null>('general.timezone')) ?? DEFAULT_TIMEZONE;
}

function userIdOf(ctx: RequestContext): string | null {
  return ctx.principal.kind === 'user' ? ctx.principal.id : null;
}

function scheduleProblem(err: unknown, field: 'schedule' | 'timezone' = 'schedule'): unknown {
  if (!(err instanceof ScheduleValidationError)) return err;
  const path = err.code === 'invalid_timezone' ? '/body/timezone' : `/body/${field}`;
  return new AppError({
    status: 422,
    code: err.code,
    errors: [{ path, code: err.code, message: err.message }],
  });
}

// --- effective cron -------------------------------------------------------------------------

export interface EffectiveCron {
  enabled: boolean;
  schedule: string;
  timezone: string;
  source: 'code' | 'platform' | 'tenant';
  /** After the platform layer: the definition allows it and the platform did not lock it. */
  tenantAdjustable: boolean;
  /** The platform layer, i.e. what a tenant resets to. */
  defaults: { enabled: boolean; schedule: string; timezone: string };
}

/**
 * Resolves the three layers (spec §12.6). A platform disable wins over any tenant value; a tenant
 * override applies only while the cron is tenant-adjustable; an override without its own schedule
 * inherits the platform schedule and (unless it names one) the tenant's `general.timezone` only
 * when it carries a schedule of its own.
 */
export function effectiveCron(
  definition: CronDefinition,
  platform: repo.CronScheduleRow | null,
  override: repo.CronOverrideRow | null,
  tenantTz: string,
): EffectiveCron {
  const codeTz = definition.timezone ?? DEFAULT_TIMEZONE;
  const defaults = {
    enabled: platform?.enabled ?? true,
    schedule: platform?.schedule ?? definition.schedule,
    timezone: platform?.timezone ?? codeTz,
  };
  const platformApplied =
    platform !== null &&
    (platform.enabled !== true || platform.schedule !== null || platform.timezone !== codeTz);
  const tenantAdjustable = definition.tenantAdjustable && (platform?.tenantAdjustable ?? true);
  if (!override || !tenantAdjustable || definition.scope === 'platform') {
    return {
      ...defaults,
      source: platformApplied ? 'platform' : 'code',
      tenantAdjustable,
      defaults,
    };
  }
  const schedule = override.schedule ?? defaults.schedule;
  const timezone = override.timezone ?? (override.schedule ? tenantTz : defaults.timezone);
  return {
    enabled: defaults.enabled && override.enabled,
    schedule,
    timezone,
    source: 'tenant',
    tenantAdjustable,
    defaults,
  };
}

function lastStatusOf(run: repo.CronRunRow | undefined): CronSummary['lastStatus'] {
  if (!run) return null;
  return run.status === 'queued' ? 'running' : run.status;
}

function lastRunAtOf(run: repo.CronRunRow | undefined): string | null {
  if (!run) return null;
  return isoOrNull(run.finishedAt ?? run.startedAt);
}

function summarize(
  definition: CronDefinition,
  platform: repo.CronScheduleRow | null,
  override: repo.CronOverrideRow | null,
  effective: EffectiveCron,
  lastRun: repo.CronRunRow | undefined,
  now: Date,
): CronSummary {
  let nextRunAt: Date | null = null;
  if (effective.enabled) {
    if (effective.source === 'tenant' && override?.schedule) {
      nextRunAt = override.nextRunAt ?? nextRun(effective.schedule, effective.timezone, now);
    } else {
      nextRunAt = platform?.nextRunAt ?? nextRun(effective.schedule, effective.timezone, now);
    }
  }
  return {
    key: definition.key,
    scope: definition.scope,
    queue: definition.queue,
    enabled: effective.enabled,
    schedule: effective.schedule,
    timezone: effective.timezone,
    source: effective.source,
    configurable: definition.configurable,
    tenantAdjustable: effective.tenantAdjustable,
    minIntervalMinutes: definition.minIntervalMinutes ?? null,
    defaults: effective.defaults,
    override:
      effective.source === 'tenant' && override
        ? {
            enabled: override.enabled,
            schedule: effective.schedule,
            timezone: effective.timezone,
            updatedBy: override.updatedBy,
            updatedAt: iso(override.updatedAt),
          }
        : null,
    nextRunAt: isoOrNull(nextRunAt),
    lastRunAt: lastRunAtOf(lastRun),
    lastStatus: lastStatusOf(lastRun),
    orphaned: platform?.orphaned ?? false,
  };
}

/** Definitions the tenant sees: tenant crons everywhere, platform crons only on the system tenant. */
function visibleCrons(ctx: RequestContext, registry: JobsRegistry): CronDefinition[] {
  const tenant = registry.cronsOf('tenant');
  return ctx.tenant.isSystem ? [...registry.cronsOf('platform'), ...tenant] : tenant;
}

function cronOr404(deps: JobsDeps, ctx: RequestContext, key: string): CronDefinition {
  const definition = deps.registry.cron(key);
  if (!definition || (definition.scope === 'platform' && !ctx.tenant.isSystem)) {
    throw new AppError({ status: 404, code: 'cron_not_found', detail: key });
  }
  return definition;
}

export async function listCrons(ctx: RequestContext, deps: JobsDeps): Promise<CronSummary[]> {
  const now = new Date();
  const definitions = visibleCrons(ctx, deps.registry);
  const [platformRows, overrides, tz] = await Promise.all([
    repo.listCronSchedules(deps.data.system.read),
    repo.listCronOverrides(ctx.db.read),
    tenantTimezone(ctx),
  ]);
  const platformByKey = new Map(platformRows.map((row) => [row.key, row]));
  const overrideByKey = new Map(overrides.map((row) => [row.key, row]));
  const lastRuns = await repo.latestCronRunsByKey(
    ctx.db.read,
    definitions.map((definition) => definition.key),
  );
  const items = definitions.map((definition) => {
    const platform = platformByKey.get(definition.key) ?? null;
    const override = overrideByKey.get(definition.key) ?? null;
    const effective = effectiveCron(definition, platform, override, tz);
    return summarize(definition, platform, override, effective, lastRuns.get(definition.key), now);
  });
  if (ctx.tenant.isSystem) {
    // Rows whose code definition disappeared: listed for the operator, never run.
    for (const row of platformRows) {
      if (!row.orphaned || deps.registry.cron(row.key)) continue;
      items.push({
        key: row.key,
        scope: row.scope,
        queue: 'default',
        enabled: false,
        schedule: row.schedule ?? '@daily',
        timezone: row.timezone,
        source: 'platform',
        configurable: false,
        tenantAdjustable: false,
        minIntervalMinutes: null,
        defaults: {
          enabled: row.enabled,
          schedule: row.schedule ?? '@daily',
          timezone: row.timezone,
        },
        override: null,
        nextRunAt: null,
        lastRunAt: isoOrNull(row.lastRunAt),
        lastStatus: null,
        orphaned: true,
      });
    }
  }
  return items.sort((a, b) => a.key.localeCompare(b.key));
}

export async function getCron(
  ctx: RequestContext,
  deps: JobsDeps,
  key: string,
): Promise<CronSummary> {
  cronOr404(deps, ctx, key);
  const summary = (await listCrons(ctx, deps)).find((item) => item.key === key);
  if (!summary) throw new AppError({ status: 404, code: 'cron_not_found', detail: key });
  return summary;
}

/** The platform layer of `key` (spec §12.6): platform admins only, any scope. */
export async function setPlatformCron(
  ctx: RequestContext,
  deps: JobsDeps,
  key: string,
  body: CronOverrideBody,
): Promise<CronSummary> {
  ctx.require('platform.jobs.manage');
  const definition = deps.registry.cron(key);
  if (!definition) throw new AppError({ status: 404, code: 'cron_not_found', detail: key });
  if (!definition.configurable) {
    throw new AppError({ status: 403, code: 'cron_not_adjustable', detail: key });
  }
  const timezone = body.timezone ?? definition.timezone ?? DEFAULT_TIMEZONE;
  try {
    assertSchedule(body.schedule, timezone);
  } catch (err) {
    throw scheduleProblem(err);
  }
  const now = new Date();
  const before = await repo.findCronSchedule(deps.data.system.read, key);
  const schedule = body.schedule === definition.schedule ? null : body.schedule;
  const nextRunAt = body.enabled ? nextRun(body.schedule, timezone, now) : null;
  const row = {
    key,
    scope: definition.scope,
    enabled: body.enabled,
    schedule,
    timezone,
    tenantAdjustable: before?.tenantAdjustable ?? definition.tenantAdjustable,
    orphaned: false,
    nextRunAt,
    updatedBy: userIdOf(ctx),
    updatedAt: now,
  };
  // The platform layer lives in the system database; the audit entry goes to the caller's tenant
  // (the system tenant, since only it reaches this code path) inside one tenant transaction.
  await ctx.db.transaction(async () => {
    await repo.upsertCronSchedule(deps.data.system.write, row, {
      enabled: row.enabled,
      schedule: row.schedule,
      timezone: row.timezone,
      nextRunAt: row.nextRunAt,
      orphaned: false,
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt,
    });
    await ctx.audit({
      action: 'platform.cron.updated',
      entityType: 'cron_schedule',
      entityId: key,
      before: before
        ? { enabled: before.enabled, schedule: before.schedule, timezone: before.timezone }
        : null,
      after: { enabled: row.enabled, schedule: row.schedule, timezone: row.timezone },
    });
  });
  await deps.stores.bus.publish(topics.platformCrons, { type: 'schedule', key });
  return getCron(ctx, deps, key);
}

/** The tenant layer of `key` (spec §12.6); platform-scope keys on the system tenant edit the platform layer. */
export async function setCronOverride(
  ctx: RequestContext,
  deps: JobsDeps,
  key: string,
  body: CronOverrideBody,
): Promise<CronSummary> {
  const definition = cronOr404(deps, ctx, key);
  if (definition.scope === 'platform') return setPlatformCron(ctx, deps, key, body);
  const [platform, before, tz] = await Promise.all([
    repo.findCronSchedule(deps.data.system.read, key),
    repo.findCronOverride(ctx.db.read, key),
    tenantTimezone(ctx),
  ]);
  const layer = effectiveCron(definition, platform, null, tz);
  if (!definition.configurable || !layer.tenantAdjustable) {
    throw new AppError({ status: 403, code: 'cron_not_adjustable', detail: key });
  }
  const floor = Math.max(
    definition.minIntervalMinutes ?? 0,
    await platformSetting<number>(deps, 'jobs.tenant_min_interval_minutes'),
  );
  const timezone = body.timezone ?? tz;
  try {
    assertSchedule(body.schedule, timezone);
    if (body.enabled) assertTenantSchedule(body.schedule, timezone, floor);
  } catch (err) {
    throw scheduleProblem(err);
  }
  const now = new Date();
  const inherits = body.schedule === layer.schedule && timezone === layer.timezone;
  const row = {
    key,
    enabled: body.enabled,
    schedule: inherits ? null : body.schedule,
    timezone: inherits ? null : timezone,
    nextRunAt: body.enabled && !inherits ? nextRun(body.schedule, timezone, now) : null,
    updatedBy: userIdOf(ctx),
    updatedAt: now,
  };
  await ctx.db.transaction(async (tx) => {
    await repo.upsertCronOverride(tx, row);
    await ctx.audit({
      action: 'cron.override_set',
      entityType: 'cron_override',
      entityId: key,
      before: before
        ? { enabled: before.enabled, schedule: before.schedule, timezone: before.timezone }
        : null,
      after: { enabled: row.enabled, schedule: row.schedule, timezone: row.timezone },
    });
  });
  await invalidateScheduler(ctx, deps, 'crons', { type: 'override', key });
  return getCron(ctx, deps, key);
}

export async function clearCronOverride(
  ctx: RequestContext,
  deps: JobsDeps,
  key: string,
): Promise<void> {
  const definition = cronOr404(deps, ctx, key);
  if (definition.scope === 'platform') {
    throw new AppError({ status: 403, code: 'cron_not_adjustable', detail: key });
  }
  const before = await repo.findCronOverride(ctx.db.read, key);
  if (!before) throw new AppError({ status: 404, code: 'not_found', detail: `override ${key}` });
  await ctx.db.transaction(async (tx) => {
    await repo.deleteCronOverride(tx, key);
    await ctx.audit({
      action: 'cron.override_cleared',
      entityType: 'cron_override',
      entityId: key,
      before: { enabled: before.enabled, schedule: before.schedule, timezone: before.timezone },
      after: null,
    });
  });
  await invalidateScheduler(ctx, deps, 'crons', { type: 'override', key });
}

async function invalidateScheduler(
  ctx: RequestContext,
  deps: JobsDeps,
  kind: 'crons' | 'tasks',
  event: Record<string, unknown>,
): Promise<void> {
  await ctx.cache.delete(SCHEDULER_CACHE_KEY);
  const topic =
    kind === 'crons' ? topics.tenantCrons(ctx.tenant.id) : topics.tenantTasks(ctx.tenant.id);
  await deps.stores.bus.publish(topic, event);
}

/** Enqueues one run of `key` now (spec §12.6 *Run now*); the history row exists before the job. */
export async function runCron(ctx: RequestContext, deps: JobsDeps, key: string): Promise<CronRun> {
  const definition = cronOr404(deps, ctx, key);
  if (definition.scope === 'platform') ctx.require('platform.jobs.manage');
  const now = new Date();
  const runId = newId();
  const row = {
    id: runId,
    key,
    origin: 'manual' as const,
    scheduledFor: now,
    status: 'queued' as const,
    attempt: 1,
  };
  await ctx.db.transaction(async (tx) => {
    await repo.insertCronRun(tx, row);
    await ctx.audit({
      action:
        definition.scope === 'platform' ? 'platform.cron.run_requested' : 'cron.run_requested',
      entityType: 'cron_run',
      entityId: runId,
      after: { key },
    });
  });
  const payload: CronJobPayload = { key, scheduledFor: iso(now), origin: 'manual', runId };
  const jobId = await deps.stores.queue.enqueue(definition.queue, {
    name: CRON_JOB,
    tenantId: ctx.tenant.id,
    payload,
    requestId: ctx.requestId,
    actor: jobActorOf(ctx.principal),
  });
  // Best effort: the runtime also records the job id when it picks the run up.
  const current = await repo.findCronRun(ctx.db.write, runId);
  if (current && current.status === 'queued')
    await repo.setCronRunJobId(ctx.db.write, runId, jobId);
  return repo.toCronRun(
    (await repo.findCronRun(ctx.db.write, runId)) ?? {
      ...row,
      jobId,
      startedAt: null,
      finishedAt: null,
      error: null,
      workerId: null,
    },
  );
}

/**
 * Enqueues one manual run of a tenant cron on another tenant (platform *Run now*, spec §6.7).
 * The caller runs on the system tenant, so the `cron_runs` row is created by the runtime when
 * the job starts on the target tenant; the audit entry lands in the system database.
 */
export async function runCronForTenant(
  ctx: RequestContext,
  deps: JobsDeps,
  key: string,
  target: { id: string; slug: string },
): Promise<CronRun> {
  const definition = cronOr404(deps, ctx, key);
  if (definition.scope !== 'tenant') {
    throw new AppError({
      status: 422,
      code: 'validation_failed',
      detail: 'platform crons run on the system tenant',
    });
  }
  const now = new Date();
  const runId = newId();
  await ctx.db.transaction(async () => {
    await ctx.audit({
      action: 'platform.cron.run_requested',
      entityType: 'cron_run',
      entityId: runId,
      after: { key, tenantId: target.id, tenantSlug: target.slug },
    });
  });
  const payload: CronJobPayload = { key, scheduledFor: iso(now), origin: 'manual', runId };
  await deps.stores.queue.enqueue(definition.queue, {
    name: CRON_JOB,
    tenantId: target.id,
    payload,
    requestId: ctx.requestId,
    actor: jobActorOf(ctx.principal),
  });
  return {
    id: runId,
    key,
    origin: 'manual',
    scheduledFor: iso(now),
    attempt: 1,
    startedAt: null,
    finishedAt: null,
    status: 'queued',
    error: null,
    workerId: null,
  };
}

interface CronRunCursor extends Record<string, string> {
  scheduledFor: string;
  id: string;
}

const isCronRunCursor = (value: unknown): value is CronRunCursor =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as CronRunCursor).scheduledFor === 'string' &&
  typeof (value as CronRunCursor).id === 'string' &&
  !Number.isNaN(Date.parse((value as CronRunCursor).scheduledFor));

export function cronRunsCursor(secret: string): CursorCodec {
  return cursorCodec(secret, 'cron-runs');
}

export async function listCronRuns(
  ctx: RequestContext,
  deps: JobsDeps,
  codec: CursorCodec,
  key: string,
  query: { limit?: number; cursor?: string },
): Promise<{ items: CronRun[]; nextCursor: string | null }> {
  cronOr404(deps, ctx, key);
  const limit = query.limit ?? 50;
  const after =
    query.cursor !== undefined ? codec.decode(query.cursor, isCronRunCursor) : undefined;
  const rows = await repo.listCronRuns(ctx.db.read, key, {
    limit,
    ...(after ? { after: { scheduledFor: new Date(after.scheduledFor), id: after.id } } : {}),
  });
  const items = rows.slice(0, limit).map(repo.toCronRun);
  const last = items[items.length - 1];
  const nextCursor =
    rows.length > limit && last
      ? codec.encode({ scheduledFor: last.scheduledFor, id: last.id })
      : null;
  return { items, nextCursor };
}

/** Validates an expression against the tenant floor and lists its next runs (spec §12.6 panel preview). */
export async function previewCron(
  ctx: RequestContext,
  deps: JobsDeps,
  body: CronPreviewBody,
): Promise<CronPreview> {
  const timezone = body.timezone ?? (await tenantTimezone(ctx));
  const now = new Date();
  try {
    assertSchedule(body.schedule, timezone);
  } catch (err) {
    if (err instanceof ScheduleValidationError) return { valid: false, error: err.code, next: [] };
    throw err;
  }
  const next = nextRuns(body.schedule, timezone, now, PREVIEW_RUNS).map(iso);
  const floor = ctx.tenant.isSystem
    ? 0
    : await platformSetting<number>(deps, 'jobs.tenant_min_interval_minutes');
  if (floor > 0 && minIntervalMinutes(body.schedule, timezone, now) < floor) {
    return { valid: false, error: 'cron_interval_too_short', next };
  }
  return { valid: true, error: null, next };
}

// --- task types and tasks -------------------------------------------------------------------

function toTaskType(definition: TaskDefinition): TaskType {
  return {
    key: definition.key,
    queue: definition.queue,
    permission: definition.permission,
    schedulable: definition.schedulable,
    sideEffects: definition.sideEffects,
    maxAttempts: definition.maxAttempts ?? DEFAULT_MAX_ATTEMPTS[definition.queue],
    paramsSchema: definition.paramsSchema,
  };
}

function permittedTasks(ctx: RequestContext, registry: JobsRegistry): TaskDefinition[] {
  return [...registry.tasks.values()].filter((definition) => ctx.can(definition.permission));
}

export function listTaskTypes(ctx: RequestContext, deps: JobsDeps): TaskType[] {
  return permittedTasks(ctx, deps.registry)
    .map(toTaskType)
    .sort((a, b) => a.key.localeCompare(b.key));
}

function taskTypeOr404(deps: JobsDeps, key: string): TaskDefinition {
  const definition = deps.registry.task(key);
  if (!definition) throw new AppError({ status: 404, code: 'unknown_task_type', detail: key });
  return definition;
}

/** Also used by the AI agent, which validates a tool call's arguments before enqueueing (§11.7). */
export function validateParams(
  definition: TaskDefinition,
  params: unknown,
  path: string,
): Record<string, unknown> {
  // Schema `default`s are applied first so that a routine or an agent may omit optional knobs.
  const value = Value.Default(definition.paramsSchema, Value.Clone(params ?? {}));
  const errors = validateAgainst(definition.paramsSchema, value, path);
  if (errors.length > 0) throw new AppError({ status: 422, code: 'invalid_task_params', errors });
  return value as Record<string, unknown>;
}

export interface EnqueueTaskInput {
  taskKey: string;
  name: string;
  params: Record<string, unknown>;
  origin: Task['origin'];
  scheduledTaskId?: string | null;
  requestedBy: string | null;
}

/**
 * Inserts the `tasks` row (with its audit entry) and enqueues `tasks.run` after the commit.
 * Shared by *Run now*, routines and the scheduler.
 */
export async function enqueueTask(
  ctx: RequestContext,
  deps: Pick<JobsDeps, 'registry' | 'stores'>,
  input: EnqueueTaskInput,
): Promise<repo.TaskRow> {
  const definition = deps.registry.task(input.taskKey);
  if (!definition)
    throw new AppError({ status: 404, code: 'unknown_task_type', detail: input.taskKey });
  const id = newId();
  const queuedAt = new Date();
  await ctx.db.transaction(async (tx) => {
    await repo.insertTask(tx, {
      id,
      taskKey: input.taskKey,
      name: input.name,
      params: input.params,
      origin: input.origin,
      scheduledTaskId: input.scheduledTaskId ?? null,
      status: 'queued',
      requestedBy: input.requestedBy,
      queuedAt,
    });
    // The routine is marked inside the same transaction: with the memory queue the task may run
    // (and finish) synchronously inside `enqueue`, so a later write would clobber its outcome.
    if (input.scheduledTaskId) {
      await repo.updateScheduledTask(tx, input.scheduledTaskId, { lastStatus: 'queued' });
    }
    await ctx.audit({
      action: 'task.requested',
      entityType: 'task',
      entityId: id,
      after: {
        taskKey: input.taskKey,
        origin: input.origin,
        scheduledTaskId: input.scheduledTaskId ?? null,
      },
    });
  });
  const payload: TaskJobPayload = { taskId: id };
  const jobId = await deps.stores.queue.enqueue(
    definition.queue,
    {
      name: TASK_JOB,
      tenantId: ctx.tenant.id,
      payload,
      requestId: ctx.requestId,
      actor: jobActorOf(ctx.principal),
    },
    definition.maxAttempts !== undefined ? { maxAttempts: definition.maxAttempts } : {},
  );
  const current = await repo.findTask(ctx.db.write, id);
  if (current?.status === 'queued' && !current.jobId) {
    await repo.updateTask(ctx.db.write, id, { jobId });
  }
  await deps.stores.bus.publish(topics.tenantTasks(ctx.tenant.id), {
    type: 'task',
    taskId: id,
    taskKey: input.taskKey,
    status: 'queued',
  });
  return (await repo.findTask(ctx.db.write, id)) ?? (current as repo.TaskRow);
}

export async function runTask(
  ctx: RequestContext,
  deps: JobsDeps,
  body: RunTaskBody,
): Promise<Task> {
  const definition = taskTypeOr404(deps, body.taskKey);
  ctx.require(definition.permission);
  // Task handlers run on the worker with no live session, so step-up can only be checked here,
  // against the triggering request's own ctx (spec §9.5).
  if (definition.requiresStepUp) ctx.requireStepUp();
  const params = validateParams(definition, body.params, '/body/params');
  const row = await enqueueTask(ctx, deps, {
    taskKey: definition.key,
    name: body.name ?? definition.key,
    params,
    origin: ctx.principal.kind === 'api_key' ? 'api' : 'manual',
    requestedBy: userIdOf(ctx),
  });
  return repo.toTask(row);
}

interface TaskCursor extends Record<string, string> {
  queuedAt: string;
  id: string;
}

const isTaskCursor = (value: unknown): value is TaskCursor =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as TaskCursor).queuedAt === 'string' &&
  typeof (value as TaskCursor).id === 'string' &&
  !Number.isNaN(Date.parse((value as TaskCursor).queuedAt));

export function tasksCursor(secret: string): CursorCodec {
  return cursorCodec(secret, 'tasks');
}

export async function listTasks(
  ctx: RequestContext,
  deps: JobsDeps,
  codec: CursorCodec,
  query: TaskListQuery,
): Promise<{ items: Task[]; nextCursor: string | null }> {
  const limit = query.limit ?? 50;
  const after = query.cursor !== undefined ? codec.decode(query.cursor, isTaskCursor) : undefined;
  const rows = await repo.listTasks(
    ctx.db.read,
    {
      taskKeys: permittedTasks(ctx, deps.registry).map((definition) => definition.key),
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(query.taskKey !== undefined ? { taskKey: query.taskKey } : {}),
    },
    { limit, ...(after ? { after: { queuedAt: new Date(after.queuedAt), id: after.id } } : {}) },
  );
  const items = rows.slice(0, limit).map(repo.toTask);
  const last = items[items.length - 1];
  const nextCursor =
    rows.length > limit && last ? codec.encode({ queuedAt: last.queuedAt, id: last.id }) : null;
  return { items, nextCursor };
}

async function taskOr404(ctx: RequestContext, deps: JobsDeps, id: string): Promise<repo.TaskRow> {
  const row = await repo.findTask(ctx.db.read, id);
  const definition = row ? deps.registry.task(row.taskKey) : undefined;
  if (!row || !definition || !ctx.can(definition.permission)) {
    throw new AppError({ status: 404, code: 'not_found', detail: `task ${id}` });
  }
  return row;
}

export async function getTask(ctx: RequestContext, deps: JobsDeps, id: string): Promise<Task> {
  return repo.toTask(await taskOr404(ctx, deps, id));
}

/** Queued tasks leave the queue; running ones receive the cancel signal (spec §12.6). */
export async function cancelTask(ctx: RequestContext, deps: JobsDeps, id: string): Promise<Task> {
  const row = await taskOr404(ctx, deps, id);
  const definition = deps.registry.task(row.taskKey) as TaskDefinition;
  ctx.require(definition.permission);
  const topic = topics.tenantTasks(ctx.tenant.id);
  if (row.status === 'queued') {
    if (row.jobId) await deps.stores.queue.cancel(row.jobId);
    const finishedAt = new Date();
    await ctx.db.transaction(async (tx) => {
      await repo.updateTask(tx, id, { status: 'cancelled', finishedAt });
      if (row.scheduledTaskId) {
        await repo.updateScheduledTask(tx, row.scheduledTaskId, { lastStatus: 'cancelled' });
      }
      await ctx.audit({
        action: 'task.cancelled',
        entityType: 'task',
        entityId: id,
        before: { status: row.status },
      });
    });
    await deps.stores.bus.publish(topic, {
      type: 'task',
      taskId: id,
      taskKey: row.taskKey,
      status: 'cancelled',
    });
    return getTask(ctx, deps, id);
  }
  if (row.status === 'running') {
    await ctx.db.transaction(async () => {
      await ctx.audit({
        action: 'task.cancel_requested',
        entityType: 'task',
        entityId: id,
        before: { status: row.status },
      });
    });
    await deps.stores.bus.publish(topic, { type: 'cancel', taskId: id });
    return getTask(ctx, deps, id);
  }
  throw new AppError({ status: 409, code: 'task_not_cancellable', detail: row.status });
}

export async function taskResult(
  ctx: RequestContext,
  deps: JobsDeps,
  id: string,
): Promise<FileUrl> {
  const row = await taskOr404(ctx, deps, id);
  if (!row.resultFileId)
    throw new AppError({ status: 404, code: 'task_result_missing', detail: id });
  return urlFor(ctx, { config: deps.config, tokens: deps.tokens }, row.resultFileId, 'attachment');
}

// --- scheduled tasks (routines) -------------------------------------------------------------

export async function listScheduledTasks(
  ctx: RequestContext,
): Promise<{ items: ScheduledTask[]; nextCursor: null }> {
  const rows = await repo.listScheduledTasks(ctx.db.read);
  return { items: rows.map(repo.toScheduledTask), nextCursor: null };
}

async function scheduledTaskOr404(ctx: RequestContext, id: string): Promise<repo.ScheduledTaskRow> {
  const row = await repo.findScheduledTask(ctx.db.read, id);
  if (!row) throw new AppError({ status: 404, code: 'not_found', detail: `scheduled task ${id}` });
  return row;
}

function schedulableOr422(deps: JobsDeps, ctx: RequestContext, key: string): TaskDefinition {
  const definition = deps.registry.task(key);
  if (!definition) {
    throw new AppError({
      status: 422,
      code: 'unknown_task_type',
      errors: [{ path: '/body/taskKey', code: 'enum', message: `unknown task type ${key}` }],
    });
  }
  ctx.require(definition.permission);
  if (!definition.schedulable) {
    throw new AppError({ status: 422, code: 'task_not_schedulable', detail: key });
  }
  return definition;
}

async function checkRoutineSchedule(
  deps: JobsDeps,
  schedule: string,
  timezone: string,
  enabled: boolean,
): Promise<void> {
  const floor = await platformSetting<number>(deps, 'jobs.tenant_min_interval_minutes');
  try {
    assertSchedule(schedule, timezone);
    if (enabled) assertTenantSchedule(schedule, timezone, floor);
  } catch (err) {
    throw scheduleProblem(err);
  }
}

export async function createScheduledTask(
  ctx: RequestContext,
  deps: JobsDeps,
  body: CreateScheduledTaskBody,
): Promise<ScheduledTask> {
  const definition = schedulableOr422(deps, ctx, body.taskKey);
  const params = validateParams(definition, body.params, '/body/params');
  const enabled = body.enabled ?? true;
  const timezone = body.timezone ?? (await tenantTimezone(ctx));
  await checkRoutineSchedule(deps, body.schedule, timezone, enabled);
  const max = await platformSetting<number>(deps, 'jobs.tenant_max_scheduled_tasks');
  const now = new Date();
  const id = newId();
  await ctx.db.transaction(async (tx) => {
    const count = await repo.countScheduledTasks(tx);
    if (count >= max) {
      throw new AppError({
        status: 422,
        code: 'scheduled_tasks_limit_reached',
        detailKey: 'scheduled_tasks_limit',
        detailParams: { limit: max },
      });
    }
    await repo.insertScheduledTask(tx, {
      id,
      name: body.name,
      taskKey: definition.key,
      params,
      schedule: body.schedule,
      timezone,
      enabled,
      nextRunAt: enabled ? nextRun(body.schedule, timezone, now) : null,
      createdBy: userIdOf(ctx),
      updatedBy: userIdOf(ctx),
      createdAt: now,
      updatedAt: now,
    });
    await ctx.audit({
      action: 'scheduled_task.created',
      entityType: 'scheduled_task',
      entityId: id,
      after: {
        name: body.name,
        taskKey: definition.key,
        schedule: body.schedule,
        timezone,
        enabled,
      },
    });
  });
  await invalidateScheduler(ctx, deps, 'tasks', { type: 'schedule', scheduledTaskId: id });
  return repo.toScheduledTask(await scheduledTaskOr404(ctx, id));
}

export async function updateScheduledTask(
  ctx: RequestContext,
  deps: JobsDeps,
  id: string,
  body: UpdateScheduledTaskBody,
): Promise<ScheduledTask> {
  const before = await scheduledTaskOr404(ctx, id);
  const definition = schedulableOr422(deps, ctx, body.taskKey ?? before.taskKey);
  const params =
    body.params !== undefined || body.taskKey !== undefined
      ? validateParams(definition, body.params ?? before.params, '/body/params')
      : before.params;
  const enabled = body.enabled ?? before.enabled;
  const schedule = body.schedule ?? before.schedule;
  const timezone = body.timezone ?? before.timezone;
  await checkRoutineSchedule(deps, schedule, timezone, enabled);
  const now = new Date();
  const set = {
    name: body.name ?? before.name,
    taskKey: definition.key,
    params,
    schedule,
    timezone,
    enabled,
    nextRunAt: enabled ? nextRun(schedule, timezone, now) : null,
    updatedBy: userIdOf(ctx),
    updatedAt: now,
  };
  await ctx.db.transaction(async (tx) => {
    await repo.updateScheduledTask(tx, id, set);
    await ctx.audit({
      action: 'scheduled_task.updated',
      entityType: 'scheduled_task',
      entityId: id,
      before: {
        name: before.name,
        taskKey: before.taskKey,
        schedule: before.schedule,
        timezone: before.timezone,
        enabled: before.enabled,
      },
      after: { name: set.name, taskKey: set.taskKey, schedule, timezone, enabled },
    });
  });
  await invalidateScheduler(ctx, deps, 'tasks', { type: 'schedule', scheduledTaskId: id });
  return repo.toScheduledTask(await scheduledTaskOr404(ctx, id));
}

export async function deleteScheduledTask(
  ctx: RequestContext,
  deps: JobsDeps,
  id: string,
): Promise<void> {
  const before = await scheduledTaskOr404(ctx, id);
  await ctx.db.transaction(async (tx) => {
    await repo.deleteScheduledTask(tx, id);
    await ctx.audit({
      action: 'scheduled_task.deleted',
      entityType: 'scheduled_task',
      entityId: id,
      before: { name: before.name, taskKey: before.taskKey, schedule: before.schedule },
    });
  });
  await invalidateScheduler(ctx, deps, 'tasks', { type: 'schedule', scheduledTaskId: id });
}

/** Runs a routine now, outside its schedule; the task records `origin: manual`. */
export async function runScheduledTask(
  ctx: RequestContext,
  deps: JobsDeps,
  id: string,
): Promise<Task> {
  const routine = await scheduledTaskOr404(ctx, id);
  const definition = taskTypeOr404(deps, routine.taskKey);
  ctx.require(definition.permission);
  const row = await enqueueTask(ctx, deps, {
    taskKey: routine.taskKey,
    name: routine.name,
    params: routine.params,
    origin: 'manual',
    scheduledTaskId: id,
    requestedBy: userIdOf(ctx),
  });
  return repo.toTask(row);
}

// --- overview -------------------------------------------------------------------------------

export async function overview(
  deps: Pick<JobsDeps, 'stores'>,
  scope: { tenantId?: string },
): Promise<JobsOverview> {
  const [queues, deadLetters] = await Promise.all([
    deps.stores.queue.stats(),
    deps.stores.queue.deadLetters({ ...scope, limit: 100 }),
  ]);
  return {
    backend: deps.stores.queue.backend,
    queues,
    deadLetters: deadLetters.map((letter) => ({
      id: letter.id,
      queue: letter.queue,
      name: letter.name,
      tenantId: letter.tenantId,
      payload: letter.payload,
      attempts: letter.attempts,
      maxAttempts: letter.maxAttempts,
      error: letter.error,
      createdAt: iso(letter.createdAt),
      failedAt: isoOrNull(letter.failedAt),
    })),
  };
}
