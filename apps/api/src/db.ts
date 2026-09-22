/**
 * Data layer of a process (spec §7.2–§7.4): the system `DbRouter` and the `TenantDbManager`
 * built from the validated configuration. `main.ts` and `worker.ts` create one at boot and
 * close it on shutdown; the ctx plugin turns it into `request.ctx.db` per request.
 */
import type { Logger } from 'pino';

import { parseEncryptionKeys, type MjolnirConfig } from '@mjolnir/config';
import { envKeyProvider, type KeyProvider } from '@mjolnir/crypto';
import {
  REQUIRED_TENANT_SCHEMA_VERSION,
  createDbRouter,
  createSystemPools,
  createTenantDbManager,
  type DbRouter,
  type QueryEvent,
  type TenantDbManager,
} from '@mjolnir/db';

import { recordDbQuery } from './lib/metrics.js';
import { perf } from './lib/perf.js';
import { recordDbSpan } from './lib/tracing.js';

export interface DataLayer {
  /** Router of the system database (registry, platform tables, the system tenant's data). */
  readonly system: DbRouter;
  readonly tenants: TenantDbManager;
  readonly keys: KeyProvider;
  close(): Promise<void>;
}

export interface DataLayerOptions {
  config: MjolnirConfig;
  log: Logger;
  /** `api` or `worker`; becomes the driver's `application_name`. */
  service: string;
}

/** Slow statements reach the performance stream (spec §17.5); the threshold is applied by `perf`. */
function onQuery(event: QueryEvent): void {
  perf.record('db.slow_query', {
    durationMs: event.durationMs,
    pool: event.pool,
    rows: event.rows,
    sql: event.sql,
  });
  recordDbQuery({ pool: event.pool, durationMs: event.durationMs, error: Boolean(event.error) });
  recordDbSpan({ pool: event.pool, durationMs: event.durationMs, error: Boolean(event.error) });
}

export function keyProviderFrom(config: MjolnirConfig): KeyProvider {
  const parsed = parseEncryptionKeys(config.SECURITY_ENCRYPTION_KEYS);
  if (!parsed) throw new Error('SECURITY_ENCRYPTION_KEYS is empty; run ./script/reconfigure.sh');
  return envKeyProvider(parsed, config.SECURITY_ENCRYPTION_ACTIVE_KID);
}

export function createDataLayer({ config, log, service }: DataLayerOptions): DataLayer {
  const keys = keyProviderFrom(config);
  const pools = createSystemPools({ config, service, log, onQuery });
  const system = createDbRouter({ primary: pools.primary, replica: pools.replica, log });
  const tenants = createTenantDbManager({
    system,
    config,
    keys,
    log,
    requiredSchemaVersion: REQUIRED_TENANT_SCHEMA_VERSION,
    service,
    onQuery,
  });
  return {
    system,
    tenants,
    keys,
    // The manager closes the tenant pools and the system router it was given.
    close: () => tenants.close(),
  };
}
