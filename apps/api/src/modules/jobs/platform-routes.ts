/**
 * Platform layer of the jobs module (spec §12.6, §6.7): `/platform/crons` edits the platform
 * schedule of any cron, `/platform/jobs` shows the queues and the dead letters of every tenant.
 * Registered by the platform scope in multi-tenant mode (Stage 6); the system tenant reaches the
 * same behaviour through `/v1/crons` in the meantime.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import { CronOverrideBody, CronRun, CronSummary, JobsOverview } from '@mjolnir/schemas';

import { CronKeyParams, DeadLetterParams } from './schemas.js';
import { createJobsDeps, listCrons, overview, runCron, setPlatformCron, type JobsDeps } from './service.js';
import { AppError } from '../../lib/problem.js';
import { errorResponses, NoContent, ref } from '../../lib/schemas.js';

const platformJobsRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { config } = app.apiConfig;
  let cached: JobsDeps | null = null;
  const deps = (): JobsDeps => {
    if (cached) return cached;
    if (!app.data) throw new AppError({ status: 503, code: 'service_unavailable' });
    cached = createJobsDeps({ config, data: app.data, registry: app.registry, stores: app.stores });
    return cached;
  };

  app.get(
    '/platform/crons',
    {
      config: { permission: 'platform.jobs.manage' },
      schema: {
        tags: ['platform'],
        summary: 'List every cron with its platform schedule',
        response: { 200: Type.Array(ref(CronSummary)), ...errorResponses },
      },
    },
    async (request) => listCrons(request.ctx, deps()),
  );

  app.put(
    '/platform/crons/:key',
    {
      config: { permission: 'platform.jobs.manage' },
      schema: {
        tags: ['platform'],
        summary: 'Set the platform schedule of a cron',
        params: CronKeyParams,
        body: CronOverrideBody,
        response: { 200: ref(CronSummary), ...errorResponses },
      },
    },
    async (request) => setPlatformCron(request.ctx, deps(), request.params.key, request.body),
  );

  app.post(
    '/platform/crons/:key/run',
    {
      config: { permission: 'platform.jobs.manage' },
      schema: {
        tags: ['platform'],
        summary: 'Run a cron now on the system tenant',
        params: CronKeyParams,
        response: { 202: ref(CronRun), ...errorResponses },
      },
    },
    async (request, reply) => {
      const run = await runCron(request.ctx, deps(), request.params.key);
      return reply.code(202).send(run);
    },
  );

  app.get(
    '/platform/jobs',
    {
      config: { permission: 'platform.jobs.manage' },
      schema: {
        tags: ['platform'],
        summary: 'Queue statistics and dead letters of every tenant',
        response: { 200: ref(JobsOverview), ...errorResponses },
      },
    },
    async () => overview(deps(), {}),
  );

  app.post(
    '/platform/jobs/dead-letters/:id/retry',
    {
      config: { permission: 'platform.jobs.manage' },
      schema: {
        tags: ['platform'],
        summary: 'Re-enqueue a dead letter',
        params: DeadLetterParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      const ok = await deps().stores.queue.retry(request.params.id);
      if (!ok) throw new AppError({ status: 404, code: 'not_found', detail: request.params.id });
      await request.ctx.db.transaction(async () => {
        await request.ctx.audit({
          action: 'platform.dead_letter.retried',
          entityType: 'dead_letter',
          entityId: request.params.id,
        });
      });
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/platform/jobs/dead-letters/:id/discard',
    {
      config: { permission: 'platform.jobs.manage' },
      schema: {
        tags: ['platform'],
        summary: 'Discard a dead letter',
        params: DeadLetterParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      const ok = await deps().stores.queue.discard(request.params.id);
      if (!ok) throw new AppError({ status: 404, code: 'not_found', detail: request.params.id });
      await request.ctx.db.transaction(async () => {
        await request.ctx.audit({
          action: 'platform.dead_letter.discarded',
          entityType: 'dead_letter',
          entityId: request.params.id,
        });
      });
      return reply.code(204).send(null);
    },
  );
};

export default platformJobsRoutes;
