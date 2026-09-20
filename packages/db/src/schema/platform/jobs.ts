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
