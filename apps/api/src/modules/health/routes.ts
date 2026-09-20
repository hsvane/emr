/**
 * Health probes (spec §17.3). `/health/live` answers as long as the process runs; `/health/ready`
 * also reports the dependencies (none yet: the data layer arrives in Stage 2) and refuses with
 * 503 while the event loop is under pressure.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import { errorResponses, ref } from '../../lib/schemas.js';
import { RELEASE } from '../../release.js';

const LiveResponse = Type.Object(
  {
    status: Type.Literal('ok'),
    service: Type.Literal('api'),
    time: Type.String({ format: 'date-time' }),
  },
  { $id: 'HealthLive' },
);

const Dependency = Type.Object(
  {
    name: Type.String(),
    status: Type.Union([Type.Literal('ok'), Type.Literal('degraded'), Type.Literal('fail')]),
    latencyMs: Type.Optional(Type.Number()),
    detail: Type.Optional(Type.String()),
  },
  { $id: 'HealthDependency' },
);

const ReadyResponse = Type.Object(
  {
    status: Type.Union([Type.Literal('ok'), Type.Literal('degraded'), Type.Literal('fail')]),
    release: Type.String(),
    config: Type.Object({ hash: Type.String() }),
    stores: Type.Object({ backend: Type.Union([Type.Literal('redis'), Type.Literal('sql')]) }),
    dependencies: Type.Array(ref(Dependency)),
  },
  { $id: 'HealthReady' },
);

const healthRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { config, configHash } = app.apiConfig;
  app.addSchema(LiveResponse);
  app.addSchema(Dependency);
  app.addSchema(ReadyResponse);

  app.get(
    '/health/live',
    {
      config: { public: true },
      schema: {
        tags: ['health'],
        summary: 'Liveness probe',
        response: { 200: ref(LiveResponse), ...errorResponses },
      },
    },
    async () => ({
      status: 'ok' as const,
      service: 'api' as const,
      time: new Date().toISOString(),
    }),
  );

  app.get(
    '/health/ready',
    {
      config: { public: true },
      schema: {
        tags: ['health'],
        summary: 'Readiness probe',
        response: { 200: ref(ReadyResponse), 503: ref(ReadyResponse), ...errorResponses },
      },
    },
    async (_request, reply) => {
      const dependencies: (typeof Dependency)['static'][] = [];
      const failing = dependencies.some((dependency) => dependency.status === 'fail');
      const degraded = dependencies.some((dependency) => dependency.status === 'degraded');
      const underPressure = app.isUnderPressure();
      const status: 'ok' | 'degraded' | 'fail' =
        failing || underPressure ? 'fail' : degraded ? 'degraded' : 'ok';
      const body = {
        status,
        release: RELEASE,
        config: { hash: configHash },
        stores: { backend: config.REDIS_URL ? ('redis' as const) : ('sql' as const) },
        dependencies,
      };
      if (status === 'fail') {
        return reply.status(503).header('retry-after', '5').send(body);
      }
      return body;
    },
  );
};

export default healthRoutes;
