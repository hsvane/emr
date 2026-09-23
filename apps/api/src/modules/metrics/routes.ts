/**
 * `GET /metrics` (spec §17, Stage 9 plan): Prometheus text exposition, gated by the bearer token
 * `LOG_METRICS_TOKEN` (§5.3). Not registered at all when the token is empty — see server.ts —
 * mirroring "empty disables the endpoint" for `LOG_OTEL_EXPORTER_URL`.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import { timingSafeEqual } from '@mjolnir/crypto';

import { registry } from '../../lib/metrics.js';
import { AppError } from '../../lib/problem.js';
import { errorResponses } from '../../lib/schemas.js';

const metricsRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { config } = app.apiConfig;

  app.get(
    '/metrics',
    {
      config: { public: true },
      schema: {
        tags: ['observability'],
        summary: 'Prometheus metrics',
        response: {
          200: Type.Unknown({ description: 'Prometheus text exposition format' }),
          ...errorResponses,
        },
      },
    },
    async (request, reply) => {
      const authorization = request.headers.authorization;
      const provided = authorization?.toLowerCase().startsWith('bearer ')
        ? authorization.slice(7).trim()
        : '';
      if (!provided || !timingSafeEqual(provided, config.LOG_METRICS_TOKEN)) {
        throw new AppError({ status: 401, code: 'unauthorized' });
      }
      reply.header('content-type', registry.contentType);
      return reply.send(await registry.metrics());
    },
  );
};

export default metricsRoutes;
