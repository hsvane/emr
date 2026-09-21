/**
 * DTOs of the jobs, crons, scheduled tasks and tasks API (spec §12.5–§12.7). Shared with the
 * panel's *Jobs* page. Cron and task descriptions are keys of the `jobs` catalog
 * (`crons.<key>.description`, `tasks.<key>.description`); the API returns the key only.
 */
import { type Static, type TLiteral, type TUnion, Type } from '@sinclair/typebox';

import { Id, NullableId, NullableString, NullableTimestamp, Timestamp } from './common.js';
import { PERMISSIONS } from './permissions.js';

const Enum = <const T extends readonly string[]>(values: T) =>
  Type.Union(values.map((value) => Type.Literal(value))) as TUnion<TLiteral<T[number]>[]>;

export const QUEUE_NAMES = [
  'default',
  'email',
  'webhooks',
  'messaging',
  'publishing',
  'translation',
  'maintenance',
  'tenant',
  'tasks',
  'ai',
] as const;
export const QueueName = Enum(QUEUE_NAMES);
export type QueueName = Static<typeof QueueName>;

export const CRON_SCOPES = ['platform', 'tenant'] as const;
export const CronScope = Enum(CRON_SCOPES);
export type CronScope = Static<typeof CronScope>;

/** Cron expression: five fields, `@hourly`, `@daily`, `@weekly` or `@monthly`. */
export const CronExpression = Type.String({ minLength: 1, maxLength: 100 });
export const TimezoneName = Type.String({ minLength: 1, maxLength: 64 });

/** A cron as a tenant sees it (spec §12.6): code defaults, platform schedule and its override. */
export const CronSummary = Type.Object(
  {
    key: Type.String(),
    scope: CronScope,
    queue: QueueName,
    /** Effective values after the three layers were applied. */
    enabled: Type.Boolean(),
    schedule: CronExpression,
    timezone: TimezoneName,
    /** `code`, `platform` or `tenant`: which layer produced the effective values. */
    source: Enum(['code', 'platform', 'tenant'] as const),
    configurable: Type.Boolean(),
    tenantAdjustable: Type.Boolean(),
    minIntervalMinutes: Type.Union([Type.Integer(), Type.Null()]),
    /** The platform layer, for the *Reset to default* action of the panel. */
    defaults: Type.Object({
      enabled: Type.Boolean(),
      schedule: CronExpression,
      timezone: TimezoneName,
    }),
    /** Present only when the tenant overrides the platform layer. */
    override: Type.Union([
      Type.Object({
        enabled: Type.Boolean(),
        schedule: CronExpression,
        timezone: TimezoneName,
        updatedBy: NullableId,
        updatedAt: Timestamp,
      }),
      Type.Null(),
    ]),
    nextRunAt: NullableTimestamp,
    lastRunAt: NullableTimestamp,
    lastStatus: Type.Union([Enum(['running', 'succeeded', 'failed'] as const), Type.Null()]),
    /** Set on platform crons whose code definition disappeared. */
    orphaned: Type.Boolean(),
  },
  { $id: 'CronSummary' },
);
export type CronSummary = Static<typeof CronSummary>;

export const CronOverrideBody = Type.Object({
  enabled: Type.Boolean(),
  schedule: CronExpression,
  timezone: Type.Optional(TimezoneName),
});
export type CronOverrideBody = Static<typeof CronOverrideBody>;

export const CRON_RUN_STATUSES = ['queued', 'running', 'succeeded', 'failed'] as const;
export const CronRunStatus = Enum(CRON_RUN_STATUSES);

export const CronRun = Type.Object(
  {
    id: Id,
    key: Type.String(),
    origin: Enum(['schedule', 'manual'] as const),
    scheduledFor: Timestamp,
    attempt: Type.Integer(),
    startedAt: NullableTimestamp,
    finishedAt: NullableTimestamp,
    status: CronRunStatus,
    error: NullableString,
    workerId: NullableString,
  },
  { $id: 'CronRun' },
);
export type CronRun = Static<typeof CronRun>;

export const CronPreview = Type.Object(
  {
    valid: Type.Boolean(),
    /** Localized problem code when invalid: `invalid_cron_expression` or `cron_interval_too_short`. */
    error: NullableString,
    next: Type.Array(Timestamp),
  },
  { $id: 'CronPreview' },
);
export type CronPreview = Static<typeof CronPreview>;

// --- tasks ---------------------------------------------------------------------------------

export const TaskType = Type.Object(
  {
    key: Type.String(),
    queue: QueueName,
    permission: Enum(PERMISSIONS),
    schedulable: Type.Boolean(),
    sideEffects: Type.Boolean(),
    maxAttempts: Type.Integer(),
    /** JSON schema of `params`, rendered as a form by the panel. */
    paramsSchema: Type.Unknown(),
  },
  { $id: 'TaskType' },
);
export type TaskType = Static<typeof TaskType>;

export const TASK_STATUSES = ['queued', 'running', 'succeeded', 'failed', 'cancelled'] as const;
export const TaskStatus = Enum(TASK_STATUSES);
export type TaskStatus = Static<typeof TaskStatus>;

export const TASK_ORIGINS = ['manual', 'schedule', 'api', 'agent'] as const;
export const TaskOrigin = Enum(TASK_ORIGINS);

export const Task = Type.Object(
  {
    id: Id,
    taskKey: Type.String(),
    name: NullableString,
    params: Type.Unknown(),
    origin: TaskOrigin,
    scheduledTaskId: NullableId,
    status: TaskStatus,
    attempts: Type.Integer(),
    progress: Type.Integer({ minimum: 0, maximum: 100 }),
    progressMessage: NullableString,
    result: Type.Unknown(),
    resultFileId: NullableId,
    error: NullableString,
    requestedBy: NullableId,
    queuedAt: Timestamp,
    startedAt: NullableTimestamp,
    finishedAt: NullableTimestamp,
  },
  { $id: 'Task' },
);
export type Task = Static<typeof Task>;

export const RunTaskBody = Type.Object({
  taskKey: Type.String({ minLength: 1, maxLength: 64 }),
  name: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
  params: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
});
export type RunTaskBody = Static<typeof RunTaskBody>;

export const ScheduledTask = Type.Object(
  {
    id: Id,
    name: Type.String(),
    taskKey: Type.String(),
    params: Type.Unknown(),
    schedule: CronExpression,
    timezone: TimezoneName,
    enabled: Type.Boolean(),
    nextRunAt: NullableTimestamp,
    lastRunAt: NullableTimestamp,
    lastStatus: Type.Union([TaskStatus, Type.Null()]),
    createdBy: NullableId,
    updatedBy: NullableId,
    createdAt: Timestamp,
    updatedAt: Timestamp,
  },
  { $id: 'ScheduledTask' },
);
export type ScheduledTask = Static<typeof ScheduledTask>;

export const CreateScheduledTaskBody = Type.Object({
  name: Type.String({ minLength: 1, maxLength: 120 }),
  taskKey: Type.String({ minLength: 1, maxLength: 64 }),
  params: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  schedule: CronExpression,
  timezone: Type.Optional(TimezoneName),
  enabled: Type.Optional(Type.Boolean()),
});
export type CreateScheduledTaskBody = Static<typeof CreateScheduledTaskBody>;

export const UpdateScheduledTaskBody = Type.Partial(CreateScheduledTaskBody);
export type UpdateScheduledTaskBody = Static<typeof UpdateScheduledTaskBody>;

// --- queues ---------------------------------------------------------------------------------

export const QueueStatsDto = Type.Object(
  {
    queue: QueueName,
    queued: Type.Integer(),
    active: Type.Integer(),
    failed: Type.Integer(),
    scheduled: Type.Integer(),
  },
  { $id: 'QueueStats' },
);
export type QueueStatsDto = Static<typeof QueueStatsDto>;

export const DeadLetterDto = Type.Object(
  {
    id: Type.String(),
    queue: QueueName,
    name: Type.String(),
    tenantId: Id,
    payload: Type.Unknown(),
    attempts: Type.Integer(),
    maxAttempts: Type.Integer(),
    error: NullableString,
    createdAt: Timestamp,
    failedAt: NullableTimestamp,
  },
  { $id: 'DeadLetter' },
);
export type DeadLetterDto = Static<typeof DeadLetterDto>;

export const JobsOverview = Type.Object(
  {
    backend: Enum(['memory', 'pg-boss', 'bullmq', 'sql'] as const),
    queues: Type.Array(QueueStatsDto),
    /** Dead letters of the tenant (every tenant on the platform routes). */
    deadLetters: Type.Array(DeadLetterDto),
  },
  { $id: 'JobsOverview' },
);
export type JobsOverview = Static<typeof JobsOverview>;

/** Real-time topics a tenant may subscribe to on `GET /v1/events` (spec §12.7). */
export const TENANT_EVENT_KINDS = ['crons', 'tasks', 'settings', 'inbox'] as const;
export type TenantEventKind = (typeof TENANT_EVENT_KINDS)[number];
