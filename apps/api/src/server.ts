/**
 * Builds the Fastify instance (spec §4.5). `main.ts` listens on it, tests inject into it and
 * `openapi.ts` reads its OpenAPI document; none of them need a network port. The data layer is
 * optional so that the OpenAPI emit and the unit tests run without a database; tenant-scoped
 * routes answer 503 until one is attached.
 */
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify, {
  LogController,
  type FastifyInstance,
  type RawReplyDefaultExpression,
  type RawRequestDefaultExpression,
  type RawServerDefault,
} from 'fastify';
import type { Logger } from 'pino';

import { trustProxyOption, type ApiConfig } from './config.js';
import type { DataLayer } from './db.js';
import { Problem, ProblemFieldError } from './lib/problem.js';
import type { Loggers } from './logging/logger.js';
import auditModule from './modules/audit/index.js';
import clientReportsModule from './modules/client-reports/index.js';
import devModule from './modules/dev/index.js';
import healthModule from './modules/health/index.js';
import publicModule from './modules/public/index.js';
import ctxPlugin from './plugins/ctx.js';
import errorHandlerPlugin from './plugins/error-handler.js';
import requestIdPlugin, { genReqId } from './plugins/request-id.js';
import requestLogPlugin from './plugins/request-log.js';
import routePolicyPlugin from './plugins/route-policy.js';
import securityPlugin from './plugins/security.js';
import swaggerPlugin from './plugins/swagger.js';

/** Request bodies larger than this are refused with 413 (file uploads use their own route scope). */
const BODY_LIMIT_BYTES = 1024 * 1024;

export interface BuildServerOptions {
  apiConfig: ApiConfig;
  loggers: Loggers;
  /** System router and tenant manager (spec §7); omitted by `openapi.ts` and DB-less tests. */
  data?: DataLayer;
}

export type App = FastifyInstance<
  RawServerDefault,
  RawRequestDefaultExpression,
  RawReplyDefaultExpression,
  Logger,
  TypeBoxTypeProvider
>;

export async function buildServer({ apiConfig, loggers, data }: BuildServerOptions): Promise<App> {
  const { config } = apiConfig;

  const app = Fastify({
    loggerInstance: loggers.logger,
    genReqId,
    requestIdHeader: false,
    // Request lines come from the request-log plugin (spec §17.1), not from Fastify's own.
    logController: new LogController({
      requestIdLogLabel: 'requestId',
      disableRequestLogging: true,
    }),
    trustProxy: trustProxyOption(config.SECURITY_TRUST_PROXY),
    bodyLimit: BODY_LIMIT_BYTES,
    // TypeBox schemas are plain JSON Schema, so Fastify's Ajv validates them: it resolves the
    // shared `$id` schemas, coerces query/params and reports the failing keyword as the field
    // error `code` (spec §10.3).
    ajv: {
      customOptions: {
        coerceTypes: 'array',
        allErrors: true,
        removeAdditional: false,
      },
    },
  }).withTypeProvider<TypeBoxTypeProvider>();

  app.decorate('apiConfig', apiConfig);
  app.decorate('loggers', loggers);
  app.decorate('data', data ?? null);
  app.addSchema(ProblemFieldError);
  app.addSchema(Problem);

  await app.register(routePolicyPlugin);
  await app.register(requestIdPlugin);
  await app.register(errorHandlerPlugin);
  await app.register(securityPlugin);
  await app.register(ctxPlugin);
  await app.register(requestLogPlugin);
  await app.register(swaggerPlugin);

  await app.register(healthModule);
  await app.register(publicModule);
  await app.register(clientReportsModule);
  await app.register(auditModule);
  if (config.APP_ENV === 'development') {
    await app.register(devModule);
  }

  return app;
}
