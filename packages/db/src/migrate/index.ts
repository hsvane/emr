/**
 * Migration commands (spec §8.2, §8.3). The system database receives both groups (its own
 * tenant tables plus the platform tables); every other tenant database receives the tenant
 * group only. Each run is serialized by the dialect's migration lock.
 */
import { eq } from 'drizzle-orm';
import type { Logger } from 'pino';

import type { MjolnirConfig } from '@mjolnir/config';
import type { KeyProvider } from '@mjolnir/crypto';

import systemJournal from '../../migrations/postgres/system/meta/_journal.json' with { type: 'json' };
import tenantJournal from '../../migrations/postgres/tenant/meta/_journal.json' with { type: 'json' };
import { createSystemPools } from '../client.js';
import { withMigrationLock } from '../dialects/postgres/lock.js';
import { newId } from '../ids.js';
import { tenantMigrationRuns, tenants } from '../schema/platform/tenants.js';
import { decryptDbUrls, listTenants } from '../tenant/registry.js';
import type { Db } from '../types.js';
import { type MigrationGroup, loadMigrations, migrationsDir } from './files.js';
import { applyMigrations, currentVersion } from './runner.js';

/** Tenant schema version this build expects; a tenant behind it is gated (spec §8.3). */
export const REQUIRED_TENANT_SCHEMA_VERSION: number = tenantJournal.entries.length;
export const REQUIRED_SYSTEM_SCHEMA_VERSION: number = systemJournal.entries.length;

export type MigrateConfig = Pick<
  MjolnirConfig,
  | 'DB_DRIVER'
  | 'DB_URL'
  | 'DB_POOL_MIN'
  | 'DB_POOL_MAX'
  | 'DB_SSL'
  | 'DB_LOG_QUERIES'
  | 'DB_READONLY_URL'
  | 'DB_READONLY_POOL_MAX'
  | 'TENANCY_MODE'
>;

export interface MigrateOptions {
  config: MigrateConfig;
  log: Logger;
  /** Overrides the package's `migrations/` folder (tests). */
  migrationsRoot?: string;
  service?: string;
}

export interface SystemMigrationSummary {
  tenant: { applied: string[]; version: number };
  system: { applied: string[]; version: number };
}

function files(group: MigrationGroup, root: string | undefined) {
  return loadMigrations(migrationsDir('postgres', group, root));
}

export async function migrateSystem(options: MigrateOptions): Promise<SystemMigrationSummary> {
  const { config, log } = options;
  const service = options.service ?? 'cli';
  const summary = await withMigrationLock(
    { url: config.DB_URL, ssl: config.DB_SSL, name: 'system', service },
    async (executor) => {
      const tenant = await applyMigrations(
        executor,
        'tenant',
        files('tenant', options.migrationsRoot),
        log,
      );
      const system = await applyMigrations(
        executor,
        'system',
        files('system', options.migrationsRoot),
        log,
      );
      return { tenant, system };
    },
  );

  // Keep the registry's view of the system tenant current (on a fresh database the seed
  // creates the row later and stamps the version itself).
  const pools = createSystemPools({ config, service, log });
  try {
    await pools.primary.db
      .update(tenants)
      .set({ schemaVersion: summary.tenant.version })
      .where(eq(tenants.isSystem, true));
  } finally {
    await pools.primary.close();
    await pools.replica?.close();
  }
  return summary;
}

export interface TenantMigrationSummary {
  tenantId: string;
  slug: string;
  fromVersion: number;
  toVersion: number;
  applied: string[];
  error?: string;
}

/** Migrates a single tenant database and records the run in the registry. */
export async function migrateTenantDatabase(
  systemDb: Db,
  tenant: { id: string; slug: string; schemaVersion: number },
  url: string,
  options: MigrateOptions,
): Promise<TenantMigrationSummary> {
  const { config, log } = options;
  const service = options.service ?? 'cli';
  const runId = newId();
  await systemDb.insert(tenantMigrationRuns).values({
    id: runId,
    tenantId: tenant.id,
    kind: 'migrate',
    step: null,
    fromVersion: tenant.schemaVersion,
    toVersion: REQUIRED_TENANT_SCHEMA_VERSION,
    status: 'running',
    error: null,
    finishedAt: null,
  });
  try {
    const result = await withMigrationLock(
      { url, ssl: config.DB_SSL, name: `tenant:${tenant.id}`, service },
      (executor) =>
        applyMigrations(executor, 'tenant', files('tenant', options.migrationsRoot), log),
    );
    await systemDb.transaction(async (tx) => {
      await tx
        .update(tenants)
        .set({ schemaVersion: result.version })
        .where(eq(tenants.id, tenant.id));
      await tx
        .update(tenantMigrationRuns)
        .set({ status: 'succeeded', toVersion: result.version, finishedAt: new Date() })
        .where(eq(tenantMigrationRuns.id, runId));
    });
    return {
      tenantId: tenant.id,
      slug: tenant.slug,
      fromVersion: tenant.schemaVersion,
      toVersion: result.version,
      applied: result.applied,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await systemDb
      .update(tenantMigrationRuns)
      .set({ status: 'failed', error: message, finishedAt: new Date() })
      .where(eq(tenantMigrationRuns.id, runId));
    log.error({ err, tenantId: tenant.id, slug: tenant.slug }, 'tenant migration failed');
    return {
      tenantId: tenant.id,
      slug: tenant.slug,
      fromVersion: tenant.schemaVersion,
      toVersion: tenant.schemaVersion,
      applied: [],
      error: message,
    };
  }
}

export interface MigrateTenantsOptions extends MigrateOptions {
  keys: KeyProvider;
  /** Only this tenant (slug); an unknown slug is an error. */
  tenant?: string;
  /** Tenants migrated in parallel (default 1, each under its own migration lock). */
  concurrency?: number;
}

/**
 * Migrates every non-system tenant database (or one with `tenant`). In single mode there is
 * none: the system database already carries the tenant tables.
 */
export async function migrateTenants(
  options: MigrateTenantsOptions,
): Promise<TenantMigrationSummary[]> {
  const { config, log } = options;
  if (config.TENANCY_MODE === 'single') return [];
  const service = options.service ?? 'cli';
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? 1));
  const pools = createSystemPools({ config, service, log });
  try {
    let rows = await listTenants(pools.primary.db);
    if (options.tenant) {
      rows = rows.filter((row) => row.slug === options.tenant);
      if (rows.length === 0) throw new Error(`unknown tenant: ${options.tenant}`);
    }
    const targets = rows.filter(
      (row) => !row.isSystem && row.status !== 'deleted' && row.status !== 'deleting',
    );
    const summaries: TenantMigrationSummary[] = [];
    let next = 0;
    const worker = async () => {
      while (next < targets.length) {
        const row = targets[next++];
        if (!row) break;
        const urls = decryptDbUrls(options.keys, row);
        if (!urls) {
          log.warn({ tenantId: row.id, slug: row.slug }, 'tenant has no database url; skipped');
          continue;
        }
        summaries.push(
          await migrateTenantDatabase(pools.primary.db, row, urls.url, { ...options, service }),
        );
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, worker));
    summaries.sort((a, b) => a.slug.localeCompare(b.slug));
    return summaries;
  } finally {
    await pools.primary.close();
    await pools.replica?.close();
  }
}

export interface MigrationStatus {
  required: { tenant: number; system: number };
  system: { tenant: number; system: number };
  tenants: { id: string; slug: string; status: string; schemaVersion: number; behind: boolean }[];
}

export async function migrationStatus(options: MigrateOptions): Promise<MigrationStatus> {
  const { config, log } = options;
  const service = options.service ?? 'cli';
  const versions = await withMigrationLock(
    { url: config.DB_URL, ssl: config.DB_SSL, name: 'system', service },
    async (executor) => ({
      tenant: await currentVersion(executor, 'tenant'),
      system: await currentVersion(executor, 'system'),
    }),
  );
  const status: MigrationStatus = {
    required: {
      tenant: REQUIRED_TENANT_SCHEMA_VERSION,
      system: REQUIRED_SYSTEM_SCHEMA_VERSION,
    },
    system: versions,
    tenants: [],
  };
  if (versions.system === 0) return status;

  const pools = createSystemPools({ config, service, log });
  try {
    for (const row of await listTenants(pools.primary.db)) {
      status.tenants.push({
        id: row.id,
        slug: row.slug,
        status: row.status,
        schemaVersion: row.schemaVersion,
        behind: row.schemaVersion < REQUIRED_TENANT_SCHEMA_VERSION,
      });
    }
  } finally {
    await pools.primary.close();
    await pools.replica?.close();
  }
  return status;
}

export { loadMigrations, migrationsDir, splitStatements } from './files.js';
export type { MigrationFile, MigrationGroup } from './files.js';
export { MigrationMismatchError, applyMigrations, currentVersion } from './runner.js';
export type { MigrationExecutor } from './executor.js';
