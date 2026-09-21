import { tenants } from './tenants.js';
import { t } from '../../dsl/index.js';

/** Platform layer of the cron configuration (spec §12.6): one row per registered key. */
export const cronSchedules = t.table('cron_schedules', {
  key: t.text('key', { length: 120 }).primaryKey(),
  scope: t.enum('scope', ['platform', 'tenant']).notNull(),
  enabled: t.boolean('enabled').notNull().default(true),
  /** Five-field expression; null means the code default. */
  schedule: t.text('schedule', { length: 120 }),
  timezone: t.text('timezone', { length: 64 }).notNull().default('UTC'),
  tenantAdjustable: t.boolean('tenant_adjustable').notNull().default(true),
  /** The key disappeared from the code; listed, never run. */
  orphaned: t.boolean('orphaned').notNull().default(false),
  nextRunAt: t.timestamp('next_run_at'),
  lastRunAt: t.timestamp('last_run_at'),
  updatedBy: t.uuidRef('updated_by'),
  updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
});

/** Derived per-tenant cron state for the platform view (spec §12.6); never tenant data. */
export const tenantCronState = t.table(
  'tenant_cron_state',
  {
    tenantId: t
      .uuidRef('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: t.text('key', { length: 120 }).notNull(),
    lastRunAt: t.timestamp('last_run_at'),
    lastStatus: t.enum('last_status', ['running', 'succeeded', 'failed']),
  },
  (cols) => [t.primaryKey({ columns: [cols.tenantId, cols.key] })],
);

/** SQL job queue for MariaDB and dialect-agnostic SQL backend (spec §12.1, §12.5). */
export const jobs = t.table(
  'jobs',
  {
    id: t.id(),
    queue: t.text('queue', { length: 32 }).notNull(),
    /** Job envelope: name, tenantId, payload, requestId?, actor? */
    data: t.json('data').notNull(),
    /** null = ready now, future = scheduled, past = should be run immediately */
    runAt: t.timestamp('run_at').notNull().defaultNow(),
    /** Current attempt (1-based) */
    attempt: t.integer('attempt').notNull().default(1),
    /** Maximum attempts before dead-letter */
    maxAttempts: t.integer('max_attempts').notNull(),
    /** Deduplication key; unique per queue/singleton key */
    singletonKey: t.text('singleton_key', { length: 255 }),
    /** When this job was started; null if not yet attempted */
    startedAt: t.timestamp('started_at'),
    /** When the worker acquired this job (lease); renewed on heartbeat */
    leaseUntil: t.timestamp('lease_until'),
    /** Error message from the last failure; null if not failed */
    lastError: t.text('last_error', { length: 2000 }),
    /** When the job was created */
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [
    /** Composite index for dequeue: status -> runAt -> id for pagination */
    t.index('jobs_queue_status_run_at').on(cols.queue, cols.runAt, cols.id),
    /** Index for singleton deduplication */
    t.index('jobs_singleton_key').on(cols.singletonKey),
  ],
);
