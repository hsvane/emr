import { t } from '../../dsl/index.js';

/**
 * Tenant registry (spec §6.2). DSNs are encrypted with AAD `tenants|db_url_enc|<id>` and
 * `tenants|db_readonly_url_enc|<id>`; the single-mode system tenant stores `DB_URL`.
 */
export const tenants = t.table(
  'tenants',
  {
    id: t.id(),
    slug: t.text('slug', { length: 64 }).notNull(),
    name: t.text('name', { length: 200 }).notNull(),
    status: t
      .enum('status', ['provisioning', 'active', 'suspended', 'deleting', 'deleted'])
      .notNull(),
    dbMode: t.enum('db_mode', ['managed', 'external']).notNull(),
    dbUrlEnc: t.text('db_url_enc'),
    dbReadonlyUrlEnc: t.text('db_readonly_url_enc'),
    /** Number of tenant migrations applied; compared with `REQUIRED_TENANT_SCHEMA_VERSION`. */
    schemaVersion: t.integer('schema_version').notNull().default(0),
    defaultLocale: t.text('default_locale', { length: 10 }).notNull(),
    isSystem: t.boolean('is_system').notNull().default(false),
    /** Owner invited at provisioning step 6 (spec §6.5); cleared once the tenant is active. */
    ownerEmail: t.text('owner_email', { length: 254 }),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    suspendedAt: t.timestamp('suspended_at'),
    deletedAt: t.timestamp('deleted_at'),
  },
  (cols) => [t.unique('tenants_slug_uq').on(cols.slug)],
);

export const tenantMigrationRuns = t.table(
  'tenant_migration_runs',
  {
    id: t.id(),
    tenantId: t
      .uuidRef('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    kind: t.enum('kind', ['provision', 'migrate', 'deprovision']).notNull(),
    /** Migration tag being applied when the run failed, for the runbook. */
    step: t.text('step', { length: 200 }),
    fromVersion: t.integer('from_version').notNull(),
    toVersion: t.integer('to_version').notNull(),
    status: t.enum('status', ['running', 'succeeded', 'failed']).notNull(),
    error: t.text('error'),
    startedAt: t.timestamp('started_at').notNull().defaultNow(),
    finishedAt: t.timestamp('finished_at'),
  },
  (cols) => [t.index('tenant_migration_runs_tenant_idx').on(cols.tenantId, cols.startedAt)],
);
