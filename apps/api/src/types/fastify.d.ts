import type { ApiConfig } from '../config.js';
import type { Loggers } from '../logging/logger.js';

declare module 'fastify' {
  interface FastifyInstance {
    apiConfig: ApiConfig;
    loggers: Loggers;
  }
}
