/**
 * API process entry point (spec §4.2): load the generated configuration, open the log streams,
 * open the data layer, build the server and listen. Configuration problems are reported and end the process with
 * exit code 1 before anything listens.
 */
import { ConfigError } from '@mjolnir/config';

import { StaleConfigError, loadApiConfig, type ApiConfig } from './config.js';
import { createDataLayer } from './db.js';
import { perf } from './lib/perf.js';
import { installFatalHandlers } from './logging/fatal.js';
import { createLoggers } from './logging/logger.js';
import { assertModeSwitchAllowed } from './modules/tenants/service.js';
import { bootLogger, installShutdown } from './process.js';
import { RELEASE } from './release.js';
import { buildServer } from './server.js';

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

  const data = createDataLayer({ config, log: loggers.logger, service: 'api' });
  // Going back to single mode with active tenants would serve them nowhere (spec §6.1).
  await assertModeSwitchAllowed(config, data.system.read);
  const app = await buildServer({ apiConfig, loggers, data });
  installShutdown(loggers, async () => {
    await app.close();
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
