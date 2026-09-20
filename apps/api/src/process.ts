/**
 * Process plumbing shared by the API and worker entry points: a minimal stderr logger for
 * failures that happen before the log streams exist, and graceful shutdown on SIGTERM/SIGINT.
 */
import pino from 'pino';

import type { Loggers } from './logging/logger.js';

/** Used only until `createLoggers` succeeds; JSON on stderr so `service.sh logs` shows it. */
export const bootLogger = pino(
  {
    level: 'info',
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label) => ({ level: label }) },
  },
  pino.destination({ fd: 2, sync: true }),
);

/** Time allowed for in-flight work before the process exits anyway. */
const SHUTDOWN_TIMEOUT_MS = 10_000;

export function installShutdown(loggers: Loggers, stop: () => Promise<void>): void {
  let stopping = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (stopping) return;
    stopping = true;
    loggers.logger.info({ signal }, 'shutting down');
    const timer = setTimeout(() => {
      loggers.logger.error({ signal }, 'shutdown timed out; exiting');
      loggers.flushSync();
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    timer.unref();
    stop()
      .then(async () => {
        loggers.logger.info('stopped');
        await loggers.close();
        process.exit(0);
      })
      .catch(async (err: unknown) => {
        loggers.logger.error({ err }, 'shutdown failed');
        await loggers.close();
        process.exit(1);
      });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
