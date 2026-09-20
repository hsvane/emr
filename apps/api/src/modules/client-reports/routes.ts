/**
 * Client error and performance reports (spec §16.4, §17.5). The panel posts uncaught errors to
 * `/v1/client-errors` (written to `panel.jsonl`) and slow page loads to `/v1/client-perf`
 * (recorded as `panel.slow_page`). Both need a live session of any tenant and are rate limited
 * per principal on top of the global budget (spec §12.4).
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import { perf } from '../../lib/perf.js';
import { errorResponses, NoContent, ref } from '../../lib/schemas.js';

/** Reports accepted per client per minute. */
const REPORTS_PER_MINUTE = 30;
const REPORT_WINDOW_MS = 60_000;

const ClientErrorReport = Type.Object(
  {
    message: Type.String({ minLength: 1, maxLength: 2000 }),
    stack: Type.Optional(Type.String({ maxLength: 20_000 })),
    url: Type.Optional(Type.String({ maxLength: 2000 })),
    userAgent: Type.Optional(Type.String({ maxLength: 500 })),
    locale: Type.Optional(Type.String({ maxLength: 20 })),
    release: Type.Optional(Type.String({ maxLength: 100 })),
  },
  { $id: 'ClientErrorReport', additionalProperties: false },
);

const ClientPerfReport = Type.Object(
  {
    page: Type.String({ minLength: 1, maxLength: 200 }),
    phase: Type.Union([Type.Literal('navigation'), Type.Literal('render'), Type.Literal('data')]),
    durationMs: Type.Number({ minimum: 0, maximum: 3_600_000 }),
    thresholdMs: Type.Optional(Type.Number({ minimum: 0 })),
    url: Type.Optional(Type.String({ maxLength: 2000 })),
    release: Type.Optional(Type.String({ maxLength: 100 })),
  },
  { $id: 'ClientPerfReport', additionalProperties: false },
);

const clientReportsRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { config } = app.apiConfig;
  app.addSchema(ClientErrorReport);
  app.addSchema(ClientPerfReport);
  const rateLimit = { max: REPORTS_PER_MINUTE, timeWindow: REPORT_WINDOW_MS };

  app.post(
    '/v1/client-errors',
    {
      config: { session: true, tenant: false, rateLimit },
      schema: {
        tags: ['client-reports'],
        summary: 'Report an uncaught panel error',
        body: ref(ClientErrorReport),
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      if (config.LOG_CLIENT_ERRORS_ENABLED) {
        // `release` is already bound to the API build; the panel build goes under its own key.
        const { message, release: clientRelease, ...rest } = request.body;
        app.loggers.panel.error(
          { ...rest, clientRelease, requestId: request.id, ip: request.ip, event: 'client.error' },
          message,
        );
      }
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/v1/client-perf',
    {
      config: { session: true, tenant: false, rateLimit },
      schema: {
        tags: ['client-reports'],
        summary: 'Report a slow panel page',
        body: ref(ClientPerfReport),
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      if (config.LOG_PERF_ENABLED) {
        // The API threshold decides, so the client's `thresholdMs` is dropped.
        const {
          durationMs,
          thresholdMs: _thresholdMs,
          release: clientRelease,
          ...rest
        } = request.body;
        perf.record(
          'panel.slow_page',
          { ...rest, clientRelease, requestId: request.id, durationMs },
          { logger: app.loggers.perfPanel },
        );
      }
      return reply.status(204).send(null);
    },
  );
};

export default clientReportsRoutes;
