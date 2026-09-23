/**
 * Integration test support (spec §18.2): an embedded Postgres, a migrated and seeded system
 * database, optional extra tenants (multi mode) and a server built with a real data layer.
 * Every log line is captured in memory.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { type MjolnirConfig } from '@mjolnir/config';
import { envKeyProvider } from '@mjolnir/crypto';
import {
  REQUIRED_TENANT_SCHEMA_VERSION,
  encryptDbUrl,
  migrateSystem,
  migrateTenants,
  newId,
  seedSystem,
  seedTenantDatabase,
  type TenantRecord,
} from '@mjolnir/db';
import { tenants } from '@mjolnir/db/schema/platform';
import { silentLog, startTestPostgres } from '@mjolnir/db/testing';
import { startTestMariadb } from '@mjolnir/db/testing/mariadb';
import { createLocalDriver, type StorageDriver } from '@mjolnir/storage';

import { buildApiConfig } from '../../src/config.js';
import { createDataLayer, type DataLayer } from '../../src/db.js';
import { attachJobRuntime, type JobRuntime } from '../../src/jobs/runtime.js';
import {
  createCapturingMailerFactory,
  type CapturingMailer,
  type CapturingMailerFactory,
} from '../../src/lib/mailer.js';
import { WhatsAppMfaSender, type MfaSender } from '../../src/lib/mfa-sender.js';
import { perf } from '../../src/lib/perf.js';
import { createLoggers, type Loggers } from '../../src/logging/logger.js';
import { buildServer, type App } from '../../src/server.js';
import { createMemoryEventBus } from '../../src/stores/event-bus.js';
import { createStores, type Stores } from '../../src/stores/index.js';
import { createMemoryJobQueue, type MemoryJobQueue } from '../../src/stores/job-queue.js';
import { captureStream, exampleConfig, type LogCapture } from '../helpers.js';

export const TEST_KEY = Buffer.alloc(32, 5).toString('base64');
export const TEST_STATE_SECRET = Buffer.alloc(32, 6).toString('base64');

/** The subset of `TestPostgres`/`TestMariadb` every test needs, regardless of dialect. */
export interface TestDb {
  createDatabase(name?: string): Promise<string>;
  url(name: string): string;
  stop(): Promise<void>;
}

export interface TestTenantSpec {
  slug: string;
  status?: TenantRecord['status'];
  schemaVersion?: number;
  defaultLocale?: string;
}

export interface TestApp {
  app: App;
  data: DataLayer;
  loggers: Loggers;
  logs: LogCapture;
  config: MjolnirConfig;
  dialect: 'postgres' | 'mariadb';
  testDb: TestDb;
  /** Admin connection string (create/drop database privileges), for tests that provision extra databases. */
  adminUrl: string;
  /** Local storage driver rooted in a temp directory removed by `close()`. */
  storage: StorageDriver;
  storageRoot: string;
  /** SQL stores on the system database with an inline job queue and an in-process bus. */
  stores: Stores;
  /** Jobs run inline inside the request that enqueued them; `pending()` lists delayed ones. */
  queue: MemoryJobQueue;
  /** The job runtime attached to the server (what the worker runs); builds scheduler contexts. */
  runtime: JobRuntime;
  /** The platform mailer (what auth flows use in tests). */
  mailer: CapturingMailer;
  mailers: CapturingMailerFactory;
  /** Credentials of the owner the seed created in the system tenant. */
  owner: { email: string; password: string };
  /** Owner credentials by tenant slug (`admin` plus every extra tenant). */
  owners: Record<string, { email: string; password: string }>;
  /** Tenant ids by slug, including the seeded system tenant under `admin`. */
  tenantIds: Record<string, string>;
  close(): Promise<void>;
}

export interface TestAppOptions {
  config?: Partial<MjolnirConfig>;
  /** Extra tenants to provision (multi mode); each gets its own migrated database. */
  tenants?: TestTenantSpec[];
  /** Registers test-only routes before the server is ready. */
  extend?: (app: App) => Promise<void>;
  /**
   * Overrides the default `WhatsAppMfaSender` (wired the same way `main.ts` wires it, against the
   * test data layer's `data.system`). Tests that never seed a `mfa_sender` channel see identical
   * behaviour either way; pass `notConfiguredMfaSender()` explicitly only to assert the
   * boot-time-unconfigured path itself.
   */
  mfaSender?: MfaSender;
}

export async function startTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  // `dialect-setup.ts` pins DB_DRIVER before any @mjolnir/db schema module is imported, so it is
  // always a real dialect by the time this runs; default to postgres only for safety.
  const dialect: 'postgres' | 'mariadb' =
    process.env.DB_DRIVER === 'mariadb' ? 'mariadb' : 'postgres';
  let testDb: TestDb;
  let adminUrl: string;
  let dropByPrefix: ((prefix: string) => Promise<void>) | null = null;
  if (dialect === 'mariadb') {
    const mariadb = await startTestMariadb();
    testDb = mariadb;
    adminUrl = mariadb.adminUrl;
    dropByPrefix = mariadb.dropByPrefix;
  } else {
    const postgres = await startTestPostgres();
    testDb = postgres;
    adminUrl = postgres.url('postgres');
  }
  // A literal name would collide across vitest's concurrently-running test files when they share
  // one live MariaDB server (spec §18.2); the embedded Postgres instance is already per-file, so
  // only MariaDB needs the suffix.
  const systemUrl = await testDb.createDatabase(
    dialect === 'mariadb' ? `system_${newId()}` : 'system',
  );
  const config = exampleConfig({
    APP_ENV: 'test',
    LOG_LEVEL: 'debug',
    DB_DRIVER: dialect,
    DB_URL: systemUrl,
    DB_POOL_MIN: 0,
    DB_POOL_MAX: 4,
    DB_TENANT_POOL_MAX: 2,
    SECURITY_ENCRYPTION_KEYS: `k1:${TEST_KEY}`,
    SECURITY_ENCRYPTION_ACTIVE_KID: 'k1',
    SECURITY_STATE_SECRET: TEST_STATE_SECRET,
    // `exampleConfig` reads the developer's own mjolnir.config; a live dev Redis there would make
    // every test file share one set of rate-limit buckets (and keep them across runs), so the
    // stores stay on SQL unless a test opts in.
    REDIS_URL: '',
    // Managed tenant databases live on the shared MariaDB server too: a per-app prefix keeps
    // files and runs apart, and `close()` drops them. The embedded Postgres is already per-file.
    ...(dialect === 'mariadb' ? { TENANCY_DB_NAME_PREFIX: `mjt_${newId().slice(-8)}_` } : {}),
    ...options.config,
  });
  const keys = envKeyProvider(new Map([['k1', TEST_KEY]]), 'k1');
  await migrateSystem({ config, log: silentLog, service: 'test' });
  const seeded = await seedSystem({ config, keys, log: silentLog, service: 'test' });
  const tenantIds: Record<string, string> = { admin: seeded.tenantId };
  if (!seeded.ownerCreated) throw new Error('seed did not create the first owner');
  const owner = seeded.ownerCreated;

  const logs = captureStream();
  const loggers = await createLoggers({
    service: 'api',
    env: config.APP_ENV,
    release: 'test',
    level: config.LOG_LEVEL,
    logDir: '',
    pretty: false,
    rotate: { maxSizeMb: 1, maxFiles: 1 },
    perfEnabled: config.LOG_PERF_ENABLED,
    stdout: logs,
    files: false,
  });
  perf.configure({ logger: loggers.perf });
  const data = createDataLayer({ config, log: loggers.logger, service: 'test' });

  for (const spec of options.tenants ?? []) {
    const id = newId();
    const url = await testDb.createDatabase(
      dialect === 'mariadb' ? `tenant_${spec.slug}_${newId()}` : `tenant_${spec.slug}`,
    );
    await data.system.write.insert(tenants).values({
      id,
      slug: spec.slug,
      name: spec.slug,
      status: spec.status ?? 'active',
      dbMode: 'managed',
      dbUrlEnc: encryptDbUrl(keys, id, url),
      dbReadonlyUrlEnc: null,
      schemaVersion: spec.schemaVersion ?? REQUIRED_TENANT_SCHEMA_VERSION,
      defaultLocale: spec.defaultLocale ?? 'en',
      isSystem: false,
    });
    tenantIds[spec.slug] = id;
  }
  const owners: Record<string, { email: string; password: string }> = { admin: owner };
  if ((options.tenants ?? []).length > 0) {
    await migrateTenants({ config, keys, log: silentLog, service: 'test' });
    for (const spec of options.tenants ?? []) {
      const tenant = await data.tenants.resolve({ slug: spec.slug });
      if (!tenant) throw new Error(`tenant ${spec.slug} not registered`);
      const router = await data.tenants.routerFor(tenant);
      const seededTenant = await router.transaction((tx) =>
        seedTenantDatabase(tx, {
          log: silentLog,
          ownerEmail: `owner@${spec.slug}.example.com`,
          locale: spec.defaultLocale ?? 'en',
        }),
      );
      if (!seededTenant.ownerCreated) throw new Error(`no owner seeded for ${spec.slug}`);
      owners[spec.slug] = seededTenant.ownerCreated;
    }
  }

  const apiConfig = buildApiConfig(config, { configHash: 'test-hash' });
  const mailers = createCapturingMailerFactory();
  const storageRoot = await mkdtemp(path.join(tmpdir(), 'mjolnir-files-'));
  const storage = createLocalDriver({ root: storageRoot });
  const queue = createMemoryJobQueue({ log: loggers.logger });
  const stores = await createStores({
    config,
    log: loggers.logger,
    service: 'test',
    data,
    overrides: { queue, bus: createMemoryEventBus(loggers.logger) },
  });
  const mfaSender =
    options.mfaSender ??
    new WhatsAppMfaSender(data.system, data.keys, config, stores.rateLimit, loggers.logger);
  const app = await buildServer({
    apiConfig,
    loggers,
    data,
    mailers,
    storage,
    loadShedding: false,
    stores,
    mfaSender,
  });
  // Jobs enqueued by requests run inline on the memory queue, with the same runtime the worker uses.
  const runtime = await attachJobRuntime({ app, stores, workerId: 'test' });
  if (!runtime) throw new Error('job runtime did not attach');
  if (options.extend) await options.extend(app);
  await app.ready();
  return {
    app,
    data,
    loggers,
    logs,
    config,
    dialect,
    testDb,
    adminUrl,
    storage,
    storageRoot,
    stores,
    queue,
    runtime,
    mailer: mailers.platformMailer,
    mailers,
    owner,
    owners,
    tenantIds,
    async close() {
      await app.close();
      await stores.close();
      await data.close();
      await loggers.close();
      await dropByPrefix?.(config.TENANCY_DB_NAME_PREFIX);
      await testDb.stop();
      await rm(storageRoot, { recursive: true, force: true });
    },
  };
}
