/**
 * Health probes (spec §17.3). `/health/live` answers as long as the process runs; `/health/ready`
 * also pings the database (and its read replica when configured) and refuses with 503 while a
 * dependency fails or the event loop is under pressure.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import type { PoolHealth } from '@mjolnir/db';

import type { DataLayer } from '../../db.js';
import { errorResponses, ref } from '../../lib/schemas.js';
import { RELEASE } from '../../release.js';
import type { Stores } from '../../stores/index.js';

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
    stores: Type.Object({
      backend: Type.Union([Type.Literal('redis'), Type.Literal('sql'), Type.Literal('memory')]),
    }),
    dependencies: Type.Array(ref(Dependency)),
  },
  { $id: 'HealthReady' },
);

type DependencyStatus = (typeof Dependency)['static'];

/** One entry per pool of the system router; tenant pools are opened lazily and not probed. */
async function databaseDependencies(data: DataLayer | null): Promise<DependencyStatus[]> {
  if (!data) return [];
  const health = await data.system.checkHealth();
  const entry = (name: string, pool: PoolHealth, degraded: boolean): DependencyStatus => ({
    name,
    status: pool.status === 'fail' ? 'fail' : degraded ? 'degraded' : 'ok',
    ...(pool.latencyMs !== undefined ? { latencyMs: pool.latencyMs } : {}),
    ...(pool.detail !== undefined ? { detail: pool.detail } : {}),
  });
  const dependencies = [entry('db', health.primary, false)];
  if (health.replica) {
    // A failing replica degrades the service (reads fall back to the primary) but keeps it ready.
    const replica = entry('db-replica', health.replica, data.system.replicaStatus() === 'degraded');
    dependencies.push(replica.status === 'fail' ? { ...replica, status: 'degraded' } : replica);
  }
  return dependencies;
}

/**
 * When the `redis` backend is selected, sessions/cache/rate-limiting/queue all live in Redis
 * (spec §12.1) — unlike the optional read replica, there is no fallback, so Redis being
 * unreachable is a hard `fail`, not `degraded`. Stage 9's chaos test found `/health/ready`
 * previously never checked this at all: it kept reporting `ok` while every `/v1/*` request was
 * already failing on the very store this probes.
 */
async function redisDependency(stores: Stores): Promise<DependencyStatus | null> {
  if (stores.backend !== 'redis' || !stores.redis) return null;
  const start = Date.now();
  try {
    await stores.redis.ping();
    return { name: 'redis', status: 'ok', latencyMs: Date.now() - start };
  } catch (error) {
    return {
      name: 'redis',
      status: 'fail',
      latencyMs: Date.now() - start,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

const healthRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { configHash } = app.apiConfig;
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
      const dependencies = await databaseDependencies(app.data);
      const redis = await redisDependency(app.stores);
      if (redis) dependencies.push(redis);
      const failing = dependencies.some((dependency) => dependency.status === 'fail');
      const degraded = dependencies.some((dependency) => dependency.status === 'degraded');
      const underPressure = app.isUnderPressure();
      const status: 'ok' | 'degraded' | 'fail' =
        failing || underPressure ? 'fail' : degraded ? 'degraded' : 'ok';
      const body = {
        status,
        release: RELEASE,
        config: { hash: configHash },
        stores: { backend: app.stores.backend },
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
