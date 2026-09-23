/**
 * Baseline HTTP security (spec §14.1, §14.2): helmet headers, CORS allow-list derived from the
 * topology, load shedding with under-pressure, and the CSRF checks on state-changing requests
 * (`X-Requested-With: mjolnir`, plus `Origin`/`Sec-Fetch-Site` against the same allow-list CORS
 * uses) — all checked before the body is parsed.
 */
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import underPressure from '@fastify/under-pressure';
import type { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';

import type { MjolnirConfig } from '@mjolnir/config';

import { AppError } from '../lib/problem.js';

export const REQUESTED_WITH_HEADER = 'x-requested-with';
export const REQUESTED_WITH_VALUE = 'mjolnir';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** Route scopes whose state-changing requests must carry the header (spec §14.2). */
const CSRF_PROTECTED_PREFIXES = ['/v1/', '/auth/', '/platform/'];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Whether `origin` (e.g. `https://app.example.com`) matches one of the CORS-allowed origins. */
export function originAllowed(origin: string, allowed: (string | RegExp)[]): boolean {
  return allowed.some((entry) =>
    typeof entry === 'string' ? entry === origin : entry.test(origin),
  );
}

/** Origins allowed by CORS: the panel origin, the extra origins and, in multi mode with a subdomain topology, every tenant subdomain. */
export function corsOrigins(config: MjolnirConfig): (string | RegExp)[] {
  const origins: (string | RegExp)[] = [];
  const appUrl = new URL(config.APP_URL);
  origins.push(appUrl.origin);
  for (const extra of config.SECURITY_CORS_EXTRA_ORIGINS.split(',')) {
    const trimmed = extra.trim();
    if (trimmed) origins.push(trimmed);
  }
  if (config.TENANCY_MODE === 'multi' && config.TENANCY_RESOLUTION !== 'path') {
    const port = appUrl.port ? `:${appUrl.port}` : '';
    origins.push(
      new RegExp(
        `^${escapeRegExp(appUrl.protocol)}//[a-z0-9-]+\\.${escapeRegExp(config.APP_BASE_DOMAIN)}${escapeRegExp(port)}$`,
        'i',
      ),
    );
  }
  return origins;
}

class UnderPressureError extends AppError {
  constructor() {
    super({ status: 503, code: 'service_unavailable', headers: { 'retry-after': '5' } });
  }
}

const securityPlugin: FastifyPluginAsync = async (app) => {
  const { config } = app.apiConfig;

  await app.register(helmet, {
    // A JSON API serves no documents; Swagger UI sets its own policy on /docs (staticCSP).
    contentSecurityPolicy: {
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    },
    crossOriginEmbedderPolicy: false,
  });

  await app.register(cors, {
    origin: corsOrigins(config),
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Accept',
      'Accept-Language',
      'Authorization',
      'Content-Type',
      'X-Request-Id',
      'X-Requested-With',
      'X-Tenant',
    ],
    exposedHeaders: ['X-Request-Id', 'Retry-After'],
    maxAge: 600,
  });

  // Load shedding (spec §14.5). Tests keep the plugin (`/health/ready` reports `isUnderPressure()`)
  // but disable the thresholds: a machine running the whole suite in parallel stalls the event loop
  // for seconds while it starts a Postgres per test file and hashes passwords.
  const shedding = app.loadShedding;
  await app.register(underPressure, {
    maxEventLoopDelay: shedding ? 1000 : 0,
    maxEventLoopUtilization: shedding ? 0.98 : 0,
    retryAfter: 5,
    customError: UnderPressureError,
  });

  const allowedOrigins = corsOrigins(config);

  app.addHook('onRequest', async (request) => {
    if (SAFE_METHODS.has(request.method)) return;
    const { url } = request;
    if (!CSRF_PROTECTED_PREFIXES.some((prefix) => url.startsWith(prefix))) return;
    if (request.headers[REQUESTED_WITH_HEADER] !== REQUESTED_WITH_VALUE) {
      throw new AppError({
        status: 403,
        code: 'csrf_rejected',
        detail: `state-changing requests require the header ${REQUESTED_WITH_HEADER}: ${REQUESTED_WITH_VALUE}`,
      });
    }
    // A browser sets Sec-Fetch-Site on every fetch/form navigation; a value of `cross-site` means
    // the request originated from a page on another site regardless of the header/CORS checks.
    const secFetchSite = request.headers['sec-fetch-site'];
    if (secFetchSite === 'cross-site') {
      throw new AppError({
        status: 403,
        code: 'csrf_rejected',
        detail: 'state-changing requests must not originate cross-site',
      });
    }
    const origin = request.headers.origin;
    if (origin && !originAllowed(origin, allowedOrigins)) {
      throw new AppError({
        status: 403,
        code: 'csrf_rejected',
        detail: 'Origin does not match an allowed origin',
      });
    }
  });
};

export default fp(securityPlugin, { name: 'security', dependencies: ['request-id'] });
