import type { StorageDriver } from '@mjolnir/storage';

import type { ApiConfig } from '../config.js';
import type { DataLayer } from '../db.js';
import type { RequestContext } from '../lib/context.js';
import type { CookiePolicy } from '../lib/cookies.js';
import type { JobsRegistry } from '../lib/jobs-registry.js';
import type { MailerFactory } from '../lib/mailer.js';
import type { MfaSender } from '../lib/mfa-sender.js';
import type { Loggers } from '../logging/logger.js';
import type { CacheStore } from '../stores/cache-store.js';
import type { Stores } from '../stores/index.js';
import type { RateLimitStore } from '../stores/rate-limit-store.js';
import type { SessionStore } from '../stores/session-store.js';


declare module 'fastify' {
  interface FastifyInstance {
    apiConfig: ApiConfig;
    loggers: Loggers;
    /** Whether the security plugin sheds load under event-loop pressure (spec §14.5). */
    loadShedding: boolean;
    /** `null` when the server was built without a database (OpenAPI emit, unit tests). */
    data: DataLayer | null;
    /** The store bundle selected at boot (spec §12.1). */
    stores: Stores;
    /** Every job, cron and task definition of the API (spec §12.6). */
    registry: JobsRegistry;
    /** `stores.sessions`: `null` without a data layer. */
    sessions: SessionStore | null;
    /** `stores.cache`, unprefixed; `ctx.cache` is the tenant-prefixed view. */
    cache: CacheStore;
    /** `stores.rateLimit`. */
    rateLimitStore: RateLimitStore;
    cookies: CookiePolicy;
    mailers: MailerFactory;
    mfaSender: MfaSender;
    /** Process-wide storage driver (spec §11.5); modules use the tenant-prefixed `ctx.storage`. */
    storage: StorageDriver;
  }
  interface FastifyRequest {
    /** Set by the ctx plugin on tenant-scoped route scopes (spec §6.4); `null` elsewhere. */
    ctx: RequestContext;
    /**
     * The exact bytes received, captured by the webhook routes' content type parser so signature
     * verification (spec §13.4) checks what the provider actually signed, not a re-stringified copy.
     */
    rawBody?: Buffer;
  }
}
