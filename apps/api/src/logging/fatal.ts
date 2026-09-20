/**
 * Process-level fatal handlers (spec §17.2): log at `fatal`, flush the streams and exit.
 */
import type { Logger } from 'pino';

export function installFatalHandlers(logger: Logger, flushSync: () => void): void {
  const die = (event: string, err: unknown): void => {
    try {
      logger.fatal({ err, event }, `${event}: exiting`);
      flushSync();
    } finally {
      process.exit(1);
    }
  };
  process.once('uncaughtException', (err) => die('uncaughtException', err));
  process.once('unhandledRejection', (reason) => die('unhandledRejection', reason));
}
