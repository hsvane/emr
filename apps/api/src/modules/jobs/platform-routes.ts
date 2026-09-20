/**
 * Platform layer of the jobs module (spec §12.6, §6.7): `/platform/crons` edits the platform
 * schedule of any cron, `/platform/jobs` shows the queues and the dead letters of every tenant.
 * Registered only in multi-tenant mode (`server.ts`); in single mode the system tenant reaches
 * the same behaviour through `/v1/crons`.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import { TenantUnavailableError } from '@mjolnir/db';
import {
  CronOverrideBody,
  CronRun,
  type CronRun as CronRunDto,
  CronSummary,
  Id,
  JobsOverview,
} from '@mjolnir/schemas';

import { CronKeyParams, DeadLetterParams } from './schemas.js';
import {
  createJobsDeps,
  listCrons,
  overview,
  runCron,
  runCronForTenant,
  setPlatformCron,
  type JobsDeps,
} from './service.js';
import { AppError, tenantUnavailable } from '../../lib/problem.js';
import { errorResponses, NoContent, ref } from '../../lib/schemas.js';
import { listActiveTenants } from '../../lib/tenant-registry.js';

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
        summary:
          'Run a cron now: a platform cron on the system tenant; a tenant cron on the given tenant or, without tenantId, on every active tenant',
        params: CronKeyParams,
        body: Type.Optional(Type.Object({ tenantId: Type.Optional(Id) })),
        response: { 202: Type.Array(ref(CronRun)), ...errorResponses },
      },
    },
    async (request, reply) => {
      const tenantId = request.body?.tenantId;
      const key = request.params.key;
      if (!tenantId) {
        const definition = deps().registry.crons.get(key);
        if (definition?.scope === 'tenant') {
          // Fan-out (spec §16.2): one job per active tenant, each with its own `tenantId`.
          const runs: CronRunDto[] = [];
          for (const tenant of await listActiveTenants(deps())) {
            if (tenant.isSystem) continue;
            runs.push(await runCronForTenant(request.ctx, deps(), key, tenant));
          }
          return reply.code(202).send(runs);
        }
        return reply.code(202).send([await runCron(request.ctx, deps(), key)]);
      }
      if (tenantId === request.ctx.tenant.id) {
        return reply.code(202).send([await runCron(request.ctx, deps(), key)]);
      }
      const target = await deps().data.tenants.resolve({ id: tenantId });
      if (!target) throw new AppError({ status: 404, code: 'tenant_not_found' });
      try {
        deps().data.tenants.gate(target);
      } catch (err) {
        if (err instanceof TenantUnavailableError) throw tenantUnavailable(err);
        throw err;
      }
      const run = await runCronForTenant(request.ctx, deps(), key, target);
      return reply.code(202).send([run]);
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
