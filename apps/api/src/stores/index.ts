/**
 * Store selection at boot (spec §12.1). One `Stores` bundle per process: Redis implementations
 * when `REDIS_URL` is set and reachable, SQL implementations on the system database otherwise
 * and, without a data layer (OpenAPI emit, unit tests), in-memory ones. The choice is fixed for
 * the lifetime of the process; `/health/ready` reports it as `stores.backend`.
 */
import { Redis } from 'ioredis';
import type { Logger } from 'pino';

import { type MjolnirConfig } from '@mjolnir/config';
import { createPgNotifier, createMysqlEventBus } from '@mjolnir/db';

import type { DataLayer } from '../db.js';
import {
  createMemoryCacheStore,
  createRedisCacheStore,
  createSqlCacheStore,
  type CacheStore,
} from './cache-store.js';
import {
  createMemoryEventBus,
  createMysqlEventBusAdapter,
  createPostgresEventBus,
  createRedisEventBus,
  type EventBus,
} from './event-bus.js';
import { createBullmqJobQueue } from './job-queue-bullmq.js';
import { createPgBossJobQueue } from './job-queue-pgboss.js';
import { createSqlJobQueue } from './job-queue-sql.js';
import { createMemoryJobQueue, type JobQueue } from './job-queue.js';
import {
  createMemoryLockProvider,
  createRedisLockProvider,
  createSqlLockProvider,
  type LockProvider,
} from './lock-provider.js';
import {
  createMemoryRateLimitStore,
  createRedisRateLimitStore,
  createSqlRateLimitStore,
  type RateLimitStore,
} from './rate-limit-store.js';
import {
  createRedisSessionStore,
  createSqlSessionStore,
  type SessionStore,
} from './session-store.js';

export type StoresBackend = 'redis' | 'sql' | 'memory';

export interface Stores {
  readonly backend: StoresBackend;
  cache: CacheStore;
  rateLimit: RateLimitStore;
  /** `null` without a data layer. */
  sessions: SessionStore | null;
  locks: LockProvider;
  bus: EventBus;
  queue: JobQueue;
  /** The shared Redis client of the `redis` backend. */
  redis: Redis | null;
  close(): Promise<void>;
}

export interface StoresOverrides {
  cache?: CacheStore;
  rateLimit?: RateLimitStore;
  sessions?: SessionStore;
  locks?: LockProvider;
  bus?: EventBus;
  queue?: JobQueue;
}

export interface CreateStoresOptions {
  config: MjolnirConfig;
  log: Logger;
  /** `api` or `worker`; names the connections. */
  service: string;
  data?: DataLayer | null;
  /**
   * Replaces individual stores whatever the backend; the test harness passes the in-memory
   * queue so jobs run inline, and DB-less tests pass nothing and get memory stores.
   */
  overrides?: StoresOverrides;
}

async function connectRedis(config: MjolnirConfig, log: Logger): Promise<Redis | null> {
  const redis = new Redis(config.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: 3,
    enableOfflineQueue: false,
    connectionName: 'mjolnir',
  });
  redis.on('error', (error) => log.warn({ err: error }, 'redis error'));
  try {
    await redis.connect();
    await redis.ping();
    return redis;
  } catch (error) {
    redis.disconnect();
    if (config.REDIS_REQUIRED) {
      throw new Error(`Redis is configured but unreachable: ${(error as Error).message}`);
    }
    log.warn(
      { err: error },
      'Redis unreachable; starting with the SQL stores (REDIS_REQUIRED=false)',
    );
    return null;
  }
}

export async function createStores(options: CreateStoresOptions): Promise<Stores> {
  const { config, log, service } = options;
  const data = options.data ?? null;
  const overrides = options.overrides ?? {};
  const closers: Array<() => Promise<void>> = [];

  let backend: StoresBackend = 'memory';
  let redis: Redis | null = null;
  let cache: CacheStore;
  let rateLimit: RateLimitStore;
  let sessions: SessionStore | null;
  let locks: LockProvider;
  let bus: EventBus;
  let queue: JobQueue;

  if (data && config.REDIS_URL) redis = await connectRedis(config, log);

  if (data && redis) {
    backend = 'redis';
    const prefix = config.REDIS_KEY_PREFIX;
    const client = redis;
    cache = createRedisCacheStore(client, prefix);
    rateLimit = createRedisRateLimitStore(client, prefix);
    sessions = createRedisSessionStore(client, prefix);
    locks = createRedisLockProvider(client, prefix);
    bus = createRedisEventBus(client, prefix, log);
    queue = createBullmqJobQueue({ redis: client, prefix, log });
    closers.push(async () => {
      await client.quit().catch(() => client.disconnect());
    });
  } else if (data) {
    backend = 'sql';
    cache = createSqlCacheStore(data.system);
    rateLimit = createSqlRateLimitStore(data.system);
    sessions = createSqlSessionStore(data.system);
    locks = createSqlLockProvider(data.system);

    // Use different event bus and job queue implementations based on database driver
    if (config.DB_DRIVER === 'mariadb') {
      const mysqlBus = createMysqlEventBus({ url: config.DB_URL, service, log });
      bus = overrides.bus ?? createMysqlEventBusAdapter(mysqlBus, log);
      queue = overrides.queue ?? createSqlJobQueue({ db: data.system, log });
    } else {
      bus =
        overrides.bus ??
        createPostgresEventBus(
          createPgNotifier({ url: config.DB_URL, ssl: config.DB_SSL, service, log }),
          log,
        );
      queue =
        overrides.queue ??
        createPgBossJobQueue({ url: config.DB_URL, ssl: config.DB_SSL, service, log });
    }
  } else {
    cache = createMemoryCacheStore();
    rateLimit = createMemoryRateLimitStore();
    sessions = null;
    locks = createMemoryLockProvider();
    bus = createMemoryEventBus(log);
    queue = createMemoryJobQueue({ log });
  }

  const stores: Stores = {
    backend,
    cache: overrides.cache ?? cache,
    rateLimit: overrides.rateLimit ?? rateLimit,
    sessions: overrides.sessions ?? sessions,
    locks: overrides.locks ?? locks,
    bus: overrides.bus ?? bus,
    queue: overrides.queue ?? queue,
    redis,
    async close() {
      await stores.queue.close();
      await stores.bus.close();
      await stores.locks.close();
      await stores.rateLimit.close();
      await stores.cache.close();
      for (const close of closers) await close();
    },
  };
  return stores;
}

export type { CacheStore } from './cache-store.js';
export type { EventBus } from './event-bus.js';
export type { JobQueue } from './job-queue.js';
export type { LockProvider } from './lock-provider.js';
export type { RateLimitStore } from './rate-limit-store.js';
export type { SessionStore } from './session-store.js';
