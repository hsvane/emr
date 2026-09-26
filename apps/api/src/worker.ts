/**
 * Worker process entry point (spec §4.2, §12). Same configuration, logging and data layer as
 * the API; consumes the `JobQueue`, runs the scheduler (crons and routines, §12.6) and publishes
 * on the `EventBus`. Several replicas may run: jobs are idempotent and the scheduler tick is
 * serialized through the `LockProvider`.
 */
// First: selects the database dialect before any table definition loads.
import './preload.js';

import { hostname } from 'node:os';

import { ConfigError } from '@mjolnir/config';
import { assertDbDriver } from '@mjolnir/db/driver';
import { createStorageDriver } from '@mjolnir/storage';

import { REPO_ROOT, StaleConfigError, loadApiConfig, type ApiConfig } from './config.js';
import { createDataLayer } from './db.js';
import { registry } from './jobs/index.js';
import { createJobRuntime, workerIdOf } from './jobs/runtime.js';
import { createScheduler } from './jobs/scheduler.js';
import { appEvents } from './lib/events.js';
import { createSmtpMailerFactory } from './lib/mailer.js';
import { startPerfRefresh } from './lib/perf-settings.js';
import { perf } from './lib/perf.js';
import { startPlatformConfig } from './lib/platform-config.js';
import { subscribeTenantRegistry } from './lib/tenant-registry.js';
import { startTracing } from './lib/tracing.js';
import { installFatalHandlers } from './logging/fatal.js';
import { createLoggers } from './logging/logger.js';
import { assertModeSwitchAllowed } from './modules/tenants/service.js';
import { bootLogger, installShutdown } from './process.js';
import { RELEASE } from './release.js';
import { createStores } from './stores/index.js';

/** Running jobs get this long to finish or observe their abort signal on shutdown. */
const DRAIN_GRACE_MS = 30_000;

async function main(): Promise<void> {
  let apiConfig: ApiConfig;
  try {
    apiConfig = loadApiConfig();
  } catch (err) {
    if (err instanceof ConfigError || err instanceof StaleConfigError) {
      bootLogger.fatal({ err }, err.message);
      process.exit(1);
    }
    throw err;
  }
  const { config } = apiConfig;
  assertDbDriver(config.DB_DRIVER);

  const loggers = await createLoggers({
    service: 'worker',
    env: config.APP_ENV,
    release: RELEASE,
    level: config.LOG_LEVEL,
    logDir: apiConfig.logDir,
    pretty: config.LOG_PRETTY,
    rotate: { maxSizeMb: config.LOG_ROTATE_MAX_SIZE_MB, maxFiles: config.LOG_ROTATE_MAX_FILES },
    perfEnabled: config.LOG_PERF_ENABLED,
  });
  const log = loggers.logger;
  perf.configure({ logger: loggers.perf });
  installFatalHandlers(log, () => loggers.flushSync());
  startTracing(config, 'worker');

  const data = createDataLayer({ config, log, service: 'worker' });
  // `.primary`, not `.read` (CLAUDE.md rule 4) — see apps/api/src/main.ts for why: a broken
  // replica must not turn this one-time boot gate into a fatal crash.
  await assertModeSwitchAllowed(config, data.system.primary);
  const stores = await createStores({ config, log, service: 'worker', data });
  // Required for both real backends (BullMQ, pg-boss): `.work()` alone only registers a handler
  // in memory, `.start()` is what actually attaches it to the queue's consumer. Without this the
  // worker boots, logs its handler/cron/task counts and looks completely healthy while never
  // processing a single job — `MemoryJobQueue` (used by the test suite) runs jobs inline on
  // `enqueue()` regardless of `.start()`, which is why no test caught this.
  await stores.queue.start();
  // Platform settings that used to be `mjolnir.config` keys (spec §5.3); `.primary` as above.
  const stopPlatformConfig = await startPlatformConfig({
    config,
    db: data.system.primary,
    keys: data.keys,
    log,
  });
  const mailers = createSmtpMailerFactory(config);
  const storage = createStorageDriver(config, { baseDir: REPO_ROOT });
  const workerId = workerIdOf(hostname(), process.pid);
  const runtime = createJobRuntime({
    config,
    data,
    stores,
    mailers,
    storage,
    registry,
    log,
    workerId,
  });
  const scheduler = createScheduler({ services: runtime.services, runtime });
  // Settings changes made by the API reach this process through the bus (spec §11.4).
  const unsubscribe = stores.bus.subscribe('platform:settings', (payload) => {
    appEvents.emit('platform:settings', payload as { key: string });
  });
  const stopPerfRefresh = startPerfRefresh({ db: data.system.read, log });
  const stopRegistry = subscribeTenantRegistry({ data, stores });

  installShutdown(loggers, async () => {
    await scheduler.stop();
    await runtime.stop(DRAIN_GRACE_MS);
    unsubscribe();
    stopPlatformConfig();
    stopPerfRefresh();
    stopRegistry();
    await stores.close();
    await mailers.close();
    await data.close();
  });

  await scheduler.reconcile();
  await runtime.start();
  scheduler.start();

  log.info(
    {
      configHash: apiConfig.configHash,
      workerId,
      stores: stores.backend,
      queue: stores.queue.backend,
      crons: registry.crons.size,
      tasks: registry.tasks.size,
    },
    'worker started',
  );
}

main().catch((err: unknown) => {
  bootLogger.fatal({ err }, 'worker failed to start');
  process.exit(1);
});
