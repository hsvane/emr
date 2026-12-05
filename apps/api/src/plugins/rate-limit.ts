/**
 * Request rate limits (spec §12.4): `@fastify/rate-limit` over the `RateLimitStore` selected at
 * boot. Keys follow the principal once one is known (session or API key) and the client IP
 * otherwise, `/auth/*` included: many devices of one venue (a screening day) share a public IP,
 * so a signed-in device must not spend the others' budget. Only `/auth/mfa/verify` is always
 * keyed by IP. Routes may tighten their own budget with
 * `config.rateLimit`, which the plugin applies on top of the global one.
 */
import rateLimit, {
  type FastifyRateLimitOptions,
  type FastifyRateLimitStore,
} from '@fastify/rate-limit';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';

import { AppError } from '../lib/problem.js';
import type { RateLimitStore } from '../stores/rate-limit-store.js';

export const RATE_LIMITS = {
  /** Per session or API key, per minute. */
  principal: 1200,
  /**
   * Per IP (or session, once signed in) on `/auth/*`, per minute. Sized for a venue where a
   * dozen or more devices sign in from behind one router.
   */
  auth: 480,
  /** Per IP on `/auth/mfa/verify`, per minute. */
  mfaVerify: 10,
} as const;

const WINDOW_MS = 60_000;

type RouteClass = 'mfa_verify' | 'auth' | 'default';

function classify(route: string | undefined): RouteClass {
  if (!route) return 'default';
  if (route === '/auth/mfa/verify') return 'mfa_verify';
  if (route.startsWith('/auth/')) return 'auth';
  return 'default';
}

function principalKey(request: FastifyRequest): string | null {
  const ctx = request.ctx as FastifyRequest['ctx'] | null;
  const principal = ctx?.principal;
  if (!principal) return null;
  switch (principal.kind) {
    case 'user':
    case 'impersonation':
      return `session:${principal.sessionId}`;
    case 'api_key':
      return `apikey:${principal.id}`;
    case 'anonymous':
      return null;
  }
}

/** Adapter from the plugin's callback store contract to `RateLimitStore`. */
function storeClass(store: RateLimitStore) {
  return class Store implements FastifyRateLimitStore {
    private readonly scope: string;
    constructor(_options: FastifyRateLimitOptions, scope = 'global') {
      this.scope = scope;
    }
    incr(
      key: string,
      callback: (error: Error | null, result?: { current: number; ttl: number }) => void,
      timeWindow: number,
      max: number,
    ): void {
      store
        .hit(`${this.scope}:${key}`, timeWindow, max)
        .then((result) =>
          callback(null, {
            current: max - result.remaining + (result.allowed ? 0 : 1),
            ttl: Math.max(0, result.resetAt.getTime() - Date.now()),
          }),
        )
        .catch((err: unknown) => callback(err instanceof Error ? err : new Error(String(err))));
    }
    child(routeOptions: Parameters<FastifyRateLimitStore['child']>[0]): FastifyRateLimitStore {
      // @fastify/rate-limit's .d.ts claims `routeOptions` is a bare RouteOptions, but at
      // runtime it's the merged rate-limit params with the real route nested under
      // `.routeInfo` (see the library's own RedisStore.child()) — the declared type doesn't
      // have `.routeInfo`, so this has to go through `unknown`.
      const info = (
        routeOptions as unknown as { routeInfo?: { method?: string | string[]; url?: string } }
      ).routeInfo;
      const method = Array.isArray(info?.method) ? info.method.join(',') : (info?.method ?? '');
      return new Store({}, `${method} ${info?.url ?? ''}`);
    }
  };
}

const rateLimitPlugin: FastifyPluginAsync = async (app) => {
  await app.register(rateLimit, {
    global: true,
    // After the auth plugin has resolved the principal, before the handler runs.
    hook: 'preHandler',
    store: storeClass(app.rateLimitStore),
    timeWindow: WINDOW_MS,
    // Health probes have no abuse surface worth limiting, and Stage 9's Redis-outage chaos test
    // found they must stay reachable precisely when a backing store (here, the rate-limit store
    // itself) is degraded — that's the whole point of a readiness probe. Without this, a Redis
    // outage turned `/health/ready` into a raw 500 instead of the graceful `degraded`/`fail`
    // body its own handler already knows how to report.
    allowList: (request) => request.url.startsWith('/health/'),
    keyGenerator(request) {
      const kind = classify(request.routeOptions.url);
      if (kind === 'mfa_verify') return `${kind}:ip:${request.ip}`;
      const principal = principalKey(request);
      if (kind === 'auth') return principal ? `${kind}:${principal}` : `${kind}:ip:${request.ip}`;
      return principal ?? `ip:${request.ip}`;
    },
    max(request) {
      switch (classify(request.routeOptions.url)) {
        case 'mfa_verify':
          return RATE_LIMITS.mfaVerify;
        case 'auth':
          return RATE_LIMITS.auth;
        case 'default':
          return RATE_LIMITS.principal;
      }
    },
    addHeaders: {
      'x-ratelimit-limit': false,
      'x-ratelimit-remaining': false,
      'x-ratelimit-reset': false,
      'retry-after': true,
    },
    addHeadersOnExceeding: {
      'x-ratelimit-limit': false,
      'x-ratelimit-remaining': false,
      'x-ratelimit-reset': false,
    },
    errorResponseBuilder(_request, context) {
      return new AppError({
        status: 429,
        code: 'rate_limited',
        headers: { 'retry-after': String(Math.max(1, Math.ceil(context.ttl / 1000))) },
      });
    },
  });
};

export default fp(rateLimitPlugin, { name: 'rate-limit', dependencies: ['auth'] });
