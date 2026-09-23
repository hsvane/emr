/**
 * Platform view of the tenant registry (spec §6.5, §12.6). The list of `active` tenants is cached
 * in `CacheStore` under `mj:platform:tenants:active` for 60 s; every registry mutation calls
 * `invalidateTenantRegistry`, which drops that entry, the in-process `TenantDbManager` cache
 * (closing the pool when the tenant stops serving) and tells the other processes over the bus
 * topic `platform:tenants` to do the same.
 */
import { listTenants, toTenantRecord, type TenantRecord } from '@mjolnir/db';

import type { DataLayer } from '../db.js';
import type { Stores } from '../stores/index.js';

export const ACTIVE_TENANTS_CACHE_KEY = 'mj:platform:tenants:active';
export const ACTIVE_TENANTS_TTL_SECONDS = 60;
export const TENANTS_TOPIC = 'platform:tenants';

export interface TenantRegistryDeps {
  data: Pick<DataLayer, 'system' | 'tenants'>;
  stores: Pick<Stores, 'cache' | 'bus'>;
}

export interface TenantRegistryEvent {
  tenantId: string;
  /** The tenant no longer serves requests: the other processes close its pool too. */
  closePool: boolean;
}

/** `active` tenants for fan-outs (scheduler, platform cron runs); cached 60 s. */
export async function listActiveTenants(deps: TenantRegistryDeps): Promise<TenantRecord[]> {
  return deps.stores.cache.getOrSet(
    ACTIVE_TENANTS_CACHE_KEY,
    ACTIVE_TENANTS_TTL_SECONDS,
    async () =>
      (await listTenants(deps.data.system.read))
        .map(toTenantRecord)
        .filter((tenant) => tenant.status === 'active'),
  );
}

/** Called after every change of a `tenants` row (status, DSN, name, locale). */
export async function invalidateTenantRegistry(
  deps: TenantRegistryDeps,
  tenantId: string,
  options: { closePool?: boolean } = {},
): Promise<void> {
  const closePool = options.closePool ?? false;
  await deps.stores.cache.delete(ACTIVE_TENANTS_CACHE_KEY);
  await deps.data.tenants.invalidate(tenantId, { closePool });
  const event: TenantRegistryEvent = { tenantId, closePool };
  await deps.stores.bus.publish(TENANTS_TOPIC, event);
}

/** Every process subscribes at boot so a mutation made elsewhere reaches its registry cache. */
export function subscribeTenantRegistry(deps: TenantRegistryDeps): () => void {
  return deps.stores.bus.subscribe(TENANTS_TOPIC, (payload) => {
    const event = payload as Partial<TenantRegistryEvent>;
    if (typeof event.tenantId !== 'string') return;
    void deps.data.tenants.invalidate(event.tenantId, { closePool: event.closePool === true });
  });
}
