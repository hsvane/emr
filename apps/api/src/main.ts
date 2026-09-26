/**
 * API process entry point (spec §4.2): load the generated configuration, open the log streams,
 * open the data layer, build the server and listen. Configuration problems are reported and end the process with
 * exit code 1 before anything listens.
 */
// First: selects the database dialect before any table definition loads.
import './preload.js';

import { ConfigError } from '@mjolnir/config';
import { assertDbDriver } from '@mjolnir/db/driver';

import { StaleConfigError, loadApiConfig, type ApiConfig } from './config.js';
import { createDataLayer } from './db.js';
import { WhatsAppMfaSender } from './lib/mfa-sender.js';
import { perf } from './lib/perf.js';
import { startTracing } from './lib/tracing.js';
import { installFatalHandlers } from './logging/fatal.js';
import { createLoggers } from './logging/logger.js';
import { assertModeSwitchAllowed } from './modules/tenants/service.js';
import { bootLogger, installShutdown } from './process.js';
import { RELEASE } from './release.js';
import { buildServer } from './server.js';
import { createStores } from './stores/index.js';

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
    service: 'api',
    env: config.APP_ENV,
    release: RELEASE,
    level: config.LOG_LEVEL,
    logDir: apiConfig.logDir,
    pretty: config.LOG_PRETTY,
    rotate: { maxSizeMb: config.LOG_ROTATE_MAX_SIZE_MB, maxFiles: config.LOG_ROTATE_MAX_FILES },
    perfEnabled: config.LOG_PERF_ENABLED,
  });
  perf.configure({ logger: loggers.perf });
  installFatalHandlers(loggers.logger, () => loggers.flushSync());
  startTracing(config, 'api');

  const data = createDataLayer({ config, log: loggers.logger, service: 'api' });
  // Going back to single mode with active tenants would serve them nowhere (spec §6.1). Uses
  // `.primary`, not `.read` (CLAUDE.md rule 4): this is a one-time boot gate, so it must not
  // depend on the optional read replica being reachable — DbRouter only starts routing reads
  // away from a broken replica *after* a health check or connection-error event observes the
  // failure (packages/db/src/router/index.ts), which hasn't had a chance to run yet this early.
  // A `.read` here previously turned "the replica happens to be down" into a fatal boot crash.
  await assertModeSwitchAllowed(config, data.system.primary);

  // Stores are created here (not left to `buildServer`'s own default) so the rate limiter used
  // by the MFA sender is the very same instance `buildServer` decorates onto the app below.
  const stores = await createStores({ config, log: loggers.logger, service: 'api', data });

  // WhatsApp MFA sender: tries the calling tenant's own channel (via `ctx.db` on each request)
  // first, falls back to the platform channel. `data.system` is the platform db in both tenancy
  // modes, so it is passed once here rather than picked by `config.TENANCY_MODE`.
  const mfaSender = new WhatsAppMfaSender(
    data.system,
    data.keys,
    config,
    stores.rateLimit,
    loggers.logger,
  );

  const app = await buildServer({ apiConfig, loggers, data, mfaSender, stores });
  installShutdown(loggers, async () => {
    await app.close();
    // `buildServer` only closes stores it created itself; since we passed our own above (so the
    // MFA sender's rate limiter is the same instance the app uses), we close them here instead.
    await stores.close();
    await data.close();
  });

  await app.listen({ host: config.SERVICES_API_HOST, port: config.SERVICES_API_PORT });
  loggers.logger.info(
    {
      tenancy: { mode: config.TENANCY_MODE, resolution: config.TENANCY_RESOLUTION },
      configHash: apiConfig.configHash,
      logDir: apiConfig.logDir,
    },
    'api started',
  );
}

main().catch((err: unknown) => {
  bootLogger.fatal({ err }, 'api failed to start');
  process.exit(1);
});
