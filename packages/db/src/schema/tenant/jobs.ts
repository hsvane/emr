import { files } from './files.js';
import { users } from './users.js';
import { t } from '../../dsl/index.js';

/** Tenant layer of the cron configuration (spec §12.6): exclusion or own schedule per key. */
export const cronOverrides = t.table('cron_overrides', {
  key: t.text('key', { length: 120 }).primaryKey(),
  enabled: t.boolean('enabled').notNull().default(true),
  /** Five-field expression; null inherits the platform layer. */
  schedule: t.text('schedule', { length: 120 }),
  /** IANA timezone; null inherits the tenant setting `general.timezone`. */
  timezone: t.text('timezone', { length: 64 }),
  /** Maintained only when the override carries an own `schedule`. */
  nextRunAt: t.timestamp('next_run_at'),
  updatedBy: t.uuidRef('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
});

/** Tenant routines: a schedulable task type with params on a schedule (spec §12.6). */
export const scheduledTasks = t.table(
  'scheduled_tasks',
  {
    id: t.id(),
    name: t.text('name', { length: 200 }).notNull(),
    taskKey: t.text('task_key', { length: 120 }).notNull(),
    params: t.json('params').$type<Record<string, unknown>>().notNull(),
    schedule: t.text('schedule', { length: 120 }).notNull(),
    timezone: t.text('timezone', { length: 64 }).notNull(),
    enabled: t.boolean('enabled').notNull().default(true),
    nextRunAt: t.timestamp('next_run_at'),
    lastRunAt: t.timestamp('last_run_at'),
    lastStatus: t.enum('last_status', ['queued', 'running', 'succeeded', 'failed', 'cancelled']),
    createdBy: t.uuidRef('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: t.uuidRef('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [t.index('scheduled_tasks_next_run_idx').on(cols.enabled, cols.nextRunAt)],
);

/** One execution of a task type (spec §12.5, §12.6). */
export const tasks = t.table(
  'tasks',
  {
    id: t.id(),
    taskKey: t.text('task_key', { length: 120 }).notNull(),
    name: t.text('name', { length: 200 }).notNull(),
    params: t.json('params').$type<Record<string, unknown>>().notNull(),
    origin: t.enum('origin', ['manual', 'schedule', 'api', 'agent']).notNull(),
    scheduledTaskId: t
      .uuidRef('scheduled_task_id')
      .references(() => scheduledTasks.id, { onDelete: 'set null' }),
    status: t
      .enum('status', ['queued', 'running', 'succeeded', 'failed', 'cancelled'])
      .notNull()
      .default('queued'),
    attempts: t.integer('attempts').notNull().default(0),
    /** 0–100. */
    progress: t.integer('progress').notNull().default(0),
    progressMessage: t.text('progress_message', { length: 500 }),
    result: t.json('result').$type<unknown>(),
    resultFileId: t.uuidRef('result_file_id').references(() => files.id, { onDelete: 'set null' }),
    error: t.text('error'),
    requestedBy: t.uuidRef('requested_by').references(() => users.id, { onDelete: 'set null' }),
    /** Queue job id while queued; lets cancel reach the queue. */
    jobId: t.text('job_id', { length: 200 }),
    queuedAt: t.timestamp('queued_at').notNull().defaultNow(),
    startedAt: t.timestamp('started_at'),
    finishedAt: t.timestamp('finished_at'),
  },
  (cols) => [
    t.index('tasks_status_idx').on(cols.status, cols.queuedAt),
    t.index('tasks_scheduled_task_idx').on(cols.scheduledTaskId),
  ],
);

/** Cron history (spec §12.6); platform crons record theirs in the system database. */
export const cronRuns = t.table(
  'cron_runs',
  {
    id: t.id(),
    key: t.text('key', { length: 120 }).notNull(),
    origin: t.enum('origin', ['schedule', 'manual']).notNull(),
    scheduledFor: t.timestamp('scheduled_for').notNull(),
    jobId: t.text('job_id', { length: 200 }),
    attempt: t.integer('attempt').notNull().default(1),
    startedAt: t.timestamp('started_at'),
    finishedAt: t.timestamp('finished_at'),
    status: t.enum('status', ['queued', 'running', 'succeeded', 'failed']).notNull(),
    error: t.text('error'),
    workerId: t.text('worker_id', { length: 128 }),
  },
  (cols) => [t.index('cron_runs_key_idx').on(cols.key, cols.scheduledFor)],
);
