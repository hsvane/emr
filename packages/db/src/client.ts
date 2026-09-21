/**
 * Driver entry point (spec §7.2): builds the pools the API and worker use from the validated
 * configuration. Stage 10 switches on `DB_DRIVER` here.
 */
import type { Logger } from 'pino';

import type { MjolnirConfig } from '@mjolnir/config';

import { createMysqlPool } from './dialects/mariadb/pool.js';
import { createPgPool } from './dialects/postgres/pool.js';
import type { DbPool, OnQuery } from './types.js';

export interface ClientOptions {
  config: Pick<
    MjolnirConfig,
    | 'DB_DRIVER'
    | 'DB_URL'
    | 'DB_POOL_MIN'
    | 'DB_POOL_MAX'
    | 'DB_SSL'
    | 'DB_LOG_QUERIES'
    | 'DB_READONLY_URL'
    | 'DB_READONLY_POOL_MAX'
  >;
  /** `api`, `worker`, `cli`, … — becomes the driver's `application_name`. */
  service: string;
  log: Logger;
  onQuery?: OnQuery;
}

export interface SystemPools {
  primary: DbPool;
  replica: DbPool | null;
}

export function createSystemPools(options: ClientOptions): SystemPools {
  const { config } = options;
  const isMariadb = config.DB_DRIVER === 'mariadb';
  const createPool = isMariadb ? createMysqlPool : createPgPool;

  const base = {
    ssl: config.DB_SSL,
    service: options.service,
    logQueries: config.DB_LOG_QUERIES,
    log: options.log,
    ...(options.onQuery ? { onQuery: options.onQuery } : {}),
  };
  const primary = createPool({
    ...base,
    name: 'system',
    url: config.DB_URL,
    min: config.DB_POOL_MIN,
    max: config.DB_POOL_MAX,
  });
  const replica = config.DB_READONLY_URL
    ? createPool({
        ...base,
        name: 'system-replica',
        url: config.DB_READONLY_URL,
        min: 0,
        max: config.DB_READONLY_POOL_MAX,
      })
    : null;
  return { primary, replica };
}

export interface TenantPoolOptions {
  name: string;
  url: string;
  max: number;
  config: Pick<MjolnirConfig, 'DB_DRIVER' | 'DB_SSL' | 'DB_LOG_QUERIES'>;
  service: string;
  log: Logger;
  onQuery?: OnQuery;
}

export function createTenantPool(options: TenantPoolOptions): DbPool {
  const isMariadb = options.config.DB_DRIVER === 'mariadb';
  const createPool = isMariadb ? createMysqlPool : createPgPool;

  return createPool({
    name: options.name,
    url: options.url,
    min: 0,
    max: options.max,
    ssl: options.config.DB_SSL,
    service: options.service,
    logQueries: options.config.DB_LOG_QUERIES,
    log: options.log,
    ...(options.onQuery ? { onQuery: options.onQuery } : {}),
  });
}
