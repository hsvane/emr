import type { ApiConfig } from '../config.js';
import type { DataLayer } from '../db.js';
import type { RequestContext } from '../lib/context.js';
import type { Loggers } from '../logging/logger.js';

declare module 'fastify' {
  interface FastifyInstance {
    apiConfig: ApiConfig;
    loggers: Loggers;
    /** `null` when the server was built without a database (OpenAPI emit, unit tests). */
    data: DataLayer | null;
  }
  interface FastifyRequest {
    /** Set by the ctx plugin on tenant-scoped route scopes (spec §6.4); `null` elsewhere. */
    ctx: RequestContext;
  }
}
