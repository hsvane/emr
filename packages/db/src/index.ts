import * as mariadbAdmin from './dialects/mariadb/admin.js';
import * as postgresAdmin from './dialects/postgres/admin.js';

export * from './ids.js';
export * from './search-text.js';
export * from './types.js';
export * from './translatable.js';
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
  rotateDbUrls,
  toTenantRecord,
} from './tenant/registry.js';
export type { RotatedDbUrls, TenantDbUrls, TenantRecord, TenantRow } from './tenant/registry.js';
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
export {
  importLegacyConfig,
  importLegacySettings,
  type LegacyImportResult,
} from './seed/legacy-config.js';
export { loadDbEnv, StaleDbEnvError } from './env.js';
export type { DbEnv } from './env.js';
export { createPgNotifier } from './dialects/postgres/notify.js';
export type { PgNotifier, PgNotifierOptions } from './dialects/postgres/notify.js';
export { createMysqlEventBus } from './dialects/mariadb/event-bus.js';
export type { MysqlEventBus, MysqlEventBusOptions } from './dialects/mariadb/event-bus.js';

const adminDriver = process.env.DB_DRIVER || 'postgres';
const adminImpl = adminDriver === 'mariadb' ? mariadbAdmin : postgresAdmin;

export const createManagedDatabase =
  adminImpl.createManagedDatabase as typeof postgresAdmin.createManagedDatabase;
export const dropManagedDatabase =
  adminImpl.dropManagedDatabase as typeof postgresAdmin.dropManagedDatabase;
export const managedDatabaseName =
  adminImpl.managedDatabaseName as typeof postgresAdmin.managedDatabaseName;
export const resetManagedPassword =
  adminImpl.resetManagedPassword as typeof postgresAdmin.resetManagedPassword;
export const tenantUrlFrom = adminImpl.tenantUrlFrom as typeof postgresAdmin.tenantUrlFrom;
export const validateExternalDsn =
  adminImpl.validateExternalDsn as typeof postgresAdmin.validateExternalDsn;
export type {
  AdminOptions,
  DsnCheck,
  ManagedDatabase,
  ManagedDatabaseSpec,
} from './dialects/postgres/admin.js';
