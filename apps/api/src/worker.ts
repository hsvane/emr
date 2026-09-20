/**
 * Worker process entry point (spec §4.2, §12). Until the job runner arrives in Stage 5 the
 * worker only proves the process model: it loads the same configuration as the API, opens its
 * own log streams (`worker.jsonl`), the data layer, and waits for a signal.
 */
import { ConfigError } from '@mjolnir/config';

import { StaleConfigError, loadApiConfig, type ApiConfig } from './config.js';
import { createDataLayer } from './db.js';
import { perf } from './lib/perf.js';
import { installFatalHandlers } from './logging/fatal.js';
import { createLoggers } from './logging/logger.js';
import { bootLogger, installShutdown } from './process.js';
import { RELEASE } from './release.js';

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
    service: 'worker',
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

  const data = createDataLayer({ config, log: loggers.logger, service: 'worker' });
  // Keeps the event loop alive until the job runner (Stage 5) takes over that role.
  const keepAlive = setInterval(() => undefined, 60_000);
  installShutdown(loggers, async () => {
    clearInterval(keepAlive);
    await data.close();
  });

  loggers.logger.info({ configHash: apiConfig.configHash }, 'worker started (idle until Stage 5)');
}

main().catch((err: unknown) => {
  bootLogger.fatal({ err }, 'worker failed to start');
  process.exit(1);
});
