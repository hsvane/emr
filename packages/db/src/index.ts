export * from './ids.js';
export * from './types.js';
export { createSystemPools, createTenantPool } from './client.js';
export type { SystemPools, TenantPoolOptions } from './client.js';
export { createDbRouter } from './router/index.js';
export type {
  DbHealth,
  DbRouter,
  ReplicaStatus,
  RequestDb,
  RouterOptions,
} from './router/index.js';
export { TenantUnavailableError, createTenantDbManager } from './tenant/manager.js';
export type {
  TenantDbManager,
  TenantDbManagerOptions,
  TenantRef,
  TenantUnavailableReason,
} from './tenant/manager.js';
export {
  decryptDbUrls,
  encryptDbUrl,
  encryptReadonlyDbUrl,
  findSystemTenant,
  findTenantById,
  findTenantBySlug,
  listTenants,
  toTenantRecord,
} from './tenant/registry.js';
export type { TenantRecord } from './tenant/registry.js';
export {
  REQUIRED_SYSTEM_SCHEMA_VERSION,
  REQUIRED_TENANT_SCHEMA_VERSION,
  migrateSystem,
  migrateTenantDatabase,
  migrateTenants,
  migrationStatus,
} from './migrate/index.js';
export type {
  MigrateConfig,
  MigrateOptions,
  MigrationStatus,
  SystemMigrationSummary,
  TenantMigrationSummary,
} from './migrate/index.js';
export {
  SYSTEM_TENANT_SLUG,
  seedRoles,
  seedSettings,
  seedSystem,
  seedTenantDatabase,
} from './seed/index.js';
export type { SeedConfig, SeedOptions, SeedResult, SeedTenantOptions } from './seed/index.js';
export { loadDbEnv, StaleDbEnvError } from './env.js';
export type { DbEnv } from './env.js';
export { createPgNotifier } from './dialects/postgres/notify.js';
export type { PgNotifier, PgNotifierOptions } from './dialects/postgres/notify.js';
export { createMysqlEventBus } from './dialects/mariadb/event-bus.js';
export type { MysqlEventBus, MysqlEventBusOptions } from './dialects/mariadb/event-bus.js';
export {
  createManagedDatabase,
  dropManagedDatabase,
  managedDatabaseName,
  resetManagedPassword,
  tenantUrlFrom,
  validateExternalDsn,
} from './dialects/postgres/admin.js';
export type { AdminOptions, DsnCheck, ManagedDatabase, ManagedDatabaseSpec } from './dialects/postgres/admin.js';
