/**
 * TenantDbManager (spec §7.4): resolves tenants from the registry and hands out the DbRouter
 * that serves them. In single mode every request maps to the system tenant and the system
 * router. In multi mode each tenant gets its own pool, opened lazily from the decrypted
 * connection string and evicted least-recently-used beyond `TENANCY_MAX_TENANT_POOLS`.
 */
import type { Logger } from 'pino';

import type { MjolnirConfig } from '@mjolnir/config';
import type { KeyProvider } from '@mjolnir/crypto';

import { createTenantPool } from '../client.js';
import { createDbRouter, type DbRouter } from '../router/index.js';
import type { OnQuery } from '../types.js';
import {
  type TenantRecord,
  type TenantRow,
  decryptDbUrls,
  findSystemTenant,
  findTenantById,
  findTenantBySlug,
  toTenantRecord,
} from './registry.js';

export type TenantUnavailableReason =
  'not_found' | 'suspended' | 'provisioning' | 'deleting' | 'schema_behind' | 'no_database';

export class TenantUnavailableError extends Error {
  constructor(
    readonly reason: TenantUnavailableReason,
    readonly tenant: TenantRecord | null = null,
  ) {
    super(`tenant unavailable: ${reason}${tenant ? ` (${tenant.slug})` : ''}`);
    this.name = 'TenantUnavailableError';
  }
}

export type TenantRef = { id: string } | { slug: string };

export interface TenantDbManager {
  readonly mode: 'single' | 'multi';
  readonly system: DbRouter;
  /** The tenant that serves the panel's platform area (and everything in single mode). */
  systemTenant(): Promise<TenantRecord>;
  /** Registry lookup; `null` for an unknown id or slug. Cached for `cacheTtlMs`. */
  resolve(ref: TenantRef): Promise<TenantRecord | null>;
  /** Throws `TenantUnavailableError` unless the tenant may serve requests (spec §6.3). */
  gate(tenant: TenantRecord): void;
  /** Router for a tenant that passed `gate()`. */
  routerFor(tenant: TenantRecord): Promise<DbRouter>;
  /** Drops cached registry rows (and the pool, when `closePool`) after a registry change. */
  invalidate(tenantId?: string, options?: { closePool?: boolean }): Promise<void>;
  /** Tenants whose pool is currently open, most recently used last. */
  openPools(): string[];
  close(): Promise<void>;
}

export interface TenantDbManagerOptions {
  system: DbRouter;
  config: Pick<
    MjolnirConfig,
    | 'TENANCY_MODE'
    | 'TENANCY_MAX_TENANT_POOLS'
    | 'DB_TENANT_POOL_MAX'
    | 'DB_DRIVER'
    | 'DB_SSL'
    | 'DB_LOG_QUERIES'
  >;
  keys: KeyProvider;
  log: Logger;
  /** `REQUIRED_TENANT_SCHEMA_VERSION` of the running build. */
  requiredSchemaVersion: number;
  service: string;
  onQuery?: OnQuery;
  cacheTtlMs?: number;
}

const DEFAULT_CACHE_TTL_MS = 60_000;

interface CacheEntry {
  row: TenantRow;
  expiresAt: number;
}

export function createTenantDbManager(options: TenantDbManagerOptions): TenantDbManager {
  const { system, config, keys, log } = options;
  const mode = config.TENANCY_MODE;
  const ttl = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
  const maxPools = Math.max(1, config.TENANCY_MAX_TENANT_POOLS);

  const byId = new Map<string, CacheEntry>();
  const bySlug = new Map<string, CacheEntry>();
  let systemEntry: CacheEntry | null = null;
  // Insertion order doubles as recency: `touch` re-inserts on every use.
  const routers = new Map<string, DbRouter>();

  const remember = (row: TenantRow): TenantRow => {
    const entry = { row, expiresAt: Date.now() + ttl };
    byId.set(row.id, entry);
    bySlug.set(row.slug, entry);
    if (row.isSystem) systemEntry = entry;
    return row;
  };

  const fresh = (entry: CacheEntry | null | undefined): TenantRow | null =>
    entry && entry.expiresAt > Date.now() ? entry.row : null;

  const lookup = async (ref: TenantRef): Promise<TenantRow | null> => {
    const cached = fresh('id' in ref ? byId.get(ref.id) : bySlug.get(ref.slug));
    if (cached) return cached;
    const row =
      'id' in ref
        ? await findTenantById(system.read, ref.id)
        : await findTenantBySlug(system.read, ref.slug);
    return row ? remember(row) : null;
  };

  const systemTenant = async (): Promise<TenantRecord> => {
    const cached = fresh(systemEntry);
    if (cached) return toTenantRecord(cached);
    const row = await findSystemTenant(system.read);
    if (!row) throw new TenantUnavailableError('not_found');
    return toTenantRecord(remember(row));
  };

  const gate = (tenant: TenantRecord): void => {
    switch (tenant.status) {
      case 'active':
        break;
      case 'suspended':
        throw new TenantUnavailableError('suspended', tenant);
      case 'provisioning':
        throw new TenantUnavailableError('provisioning', tenant);
      case 'deleting':
        throw new TenantUnavailableError('deleting', tenant);
      case 'deleted':
        throw new TenantUnavailableError('not_found', tenant);
    }
    if (tenant.schemaVersion < options.requiredSchemaVersion) {
      throw new TenantUnavailableError('schema_behind', tenant);
    }
  };

  const touch = (id: string, router: DbRouter) => {
    routers.delete(id);
    routers.set(id, router);
  };

  const evict = async () => {
    while (routers.size > maxPools) {
      const [oldest] = routers.keys();
      if (oldest === undefined) break;
      const router = routers.get(oldest);
      routers.delete(oldest);
      log.info({ tenantId: oldest }, 'tenant pool evicted');
      await router?.close();
    }
  };

  const openRouter = async (tenant: TenantRecord): Promise<DbRouter> => {
    const row = fresh(byId.get(tenant.id)) ?? (await findTenantById(system.primary, tenant.id));
    const urls = row ? decryptDbUrls(keys, row) : null;
    if (!urls) throw new TenantUnavailableError('no_database', tenant);
    const poolOptions = {
      config,
      service: options.service,
      log,
      max: config.DB_TENANT_POOL_MAX,
      ...(options.onQuery ? { onQuery: options.onQuery } : {}),
    };
    const primary = createTenantPool({
      ...poolOptions,
      name: `tenant:${tenant.slug}`,
      url: urls.url,
    });
    const replica = urls.readonlyUrl
      ? createTenantPool({
          ...poolOptions,
          name: `tenant:${tenant.slug}:replica`,
          url: urls.readonlyUrl,
        })
      : null;
    return createDbRouter({ primary, replica, log: log.child({ tenantId: tenant.id }) });
  };

  const routerFor = async (tenant: TenantRecord): Promise<DbRouter> => {
    if (mode === 'single' || tenant.isSystem) return system;
    const existing = routers.get(tenant.id);
    if (existing) {
      touch(tenant.id, existing);
      return existing;
    }
    const router = await openRouter(tenant);
    // Another request may have opened the same tenant while we awaited; keep the first.
    const raced = routers.get(tenant.id);
    if (raced) {
      await router.close();
      touch(tenant.id, raced);
      return raced;
    }
    routers.set(tenant.id, router);
    await evict();
    return router;
  };

  const invalidate = async (tenantId?: string, opts: { closePool?: boolean } = {}) => {
    if (tenantId === undefined) {
      byId.clear();
      bySlug.clear();
      systemEntry = null;
      return;
    }
    const entry = byId.get(tenantId);
    if (entry) {
      byId.delete(tenantId);
      bySlug.delete(entry.row.slug);
      if (entry.row.isSystem) systemEntry = null;
    }
    if (opts.closePool) {
      const router = routers.get(tenantId);
      routers.delete(tenantId);
      await router?.close();
    }
  };

  return {
    mode,
    system,
    systemTenant,
    async resolve(ref) {
      const row = await lookup(ref);
      return row ? toTenantRecord(row) : null;
    },
    gate,
    routerFor,
    invalidate,
    openPools: () => [...routers.keys()],
    async close() {
      const open = [...routers.values()];
      routers.clear();
      await Promise.all(open.map((router) => router.close()));
      await system.close();
    },
  };
}
