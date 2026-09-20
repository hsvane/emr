/**
 * Tenant routes of the jobs module (spec §12.5–§12.7): crons and their overrides, routines
 * (scheduled tasks), tasks, the queue overview and the `GET /v1/events` SSE stream. Every route
 * is tenant-scoped; the platform layer lives in `platform-routes.ts`.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import {
  CreateScheduledTaskBody,
  CronOverrideBody,
  CronPreview,
  CronRun,
  CronSummary,
  JobsOverview,
  Paginated,
  PaginationQuery,
  RunTaskBody,
  ScheduledTask,
  Task,
  TaskType,
  UpdateScheduledTaskBody,
} from '@mjolnir/schemas';

import { CronKeyParams, CronPreviewBody, EventsQuery, IdParams, TaskListQuery } from './schemas.js';
import {
  cancelTask,
  clearCronOverride,
  createJobsDeps,
  createScheduledTask,
  cronRunsCursor,
  deleteScheduledTask,
  getCron,
  getTask,
  listCronRuns,
  listCrons,
  listScheduledTasks,
  listTaskTypes,
  listTasks,
  overview,
  previewCron,
  runCron,
  runScheduledTask,
  runTask,
  setCronOverride,
  taskResult,
  tasksCursor,
  updateScheduledTask,
  type JobsDeps,
} from './service.js';
import { createEventStream } from './sse.js';
import { AppError } from '../../lib/problem.js';
import { errorResponses, NoContent, ref } from '../../lib/schemas.js';
import { FileUrl } from '../files/schemas.js';

const jobsRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { config } = app.apiConfig;
  const runsCodec = cronRunsCursor(config.SECURITY_STATE_SECRET);
  const taskCodec = tasksCursor(config.SECURITY_STATE_SECRET);
  let cached: JobsDeps | null = null;
  const deps = (): JobsDeps => {
    if (cached) return cached;
    if (!app.data) throw new AppError({ status: 503, code: 'service_unavailable' });
    cached = createJobsDeps({ config, data: app.data, registry: app.registry, stores: app.stores });
    return cached;
  };
  const events = createEventStream({ bus: app.stores.bus, log: app.loggers.logger });
  app.addHook('onClose', async () => events.close());

  // --- crons --------------------------------------------------------------------------------

  app.get(
    '/v1/crons',
    {
      config: { permission: 'jobs.read' },
      schema: {
        tags: ['jobs'],
        summary: 'List crons with their effective schedule',
        response: { 200: Type.Array(ref(CronSummary)), ...errorResponses },
      },
    },
    async (request) => listCrons(request.ctx, deps()),
  );

  app.post(
    '/v1/crons/preview',
    {
      config: { permission: 'jobs.read' },
      schema: {
        tags: ['jobs'],
        summary: 'Validate a cron expression and preview its next runs',
        body: CronPreviewBody,
        response: { 200: ref(CronPreview), ...errorResponses },
      },
    },
    async (request) => previewCron(request.ctx, deps(), request.body),
  );

  app.get(
    '/v1/crons/:key',
    {
      config: { permission: 'jobs.read' },
      schema: {
        tags: ['jobs'],
        summary: 'Get one cron',
        params: CronKeyParams,
        response: { 200: ref(CronSummary), ...errorResponses },
      },
    },
    async (request) => getCron(request.ctx, deps(), request.params.key),
  );

  app.put(
    '/v1/crons/:key',
    {
      config: { permission: 'jobs.manage' },
      schema: {
        tags: ['jobs'],
        summary: 'Set the tenant override of a cron',
        params: CronKeyParams,
        body: CronOverrideBody,
        response: { 200: ref(CronSummary), ...errorResponses },
      },
    },
    async (request) => setCronOverride(request.ctx, deps(), request.params.key, request.body),
  );

  app.delete(
    '/v1/crons/:key',
    {
      config: { permission: 'jobs.manage' },
      schema: {
        tags: ['jobs'],
        summary: 'Clear the tenant override of a cron',
        params: CronKeyParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await clearCronOverride(request.ctx, deps(), request.params.key);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/v1/crons/:key/run',
    {
      config: { permission: 'jobs.manage' },
      schema: {
        tags: ['jobs'],
        summary: 'Run a cron now',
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
    '/v1/crons/:key/runs',
    {
      config: { permission: 'jobs.read' },
      schema: {
        tags: ['jobs'],
        summary: 'List the runs of a cron',
        params: CronKeyParams,
        querystring: PaginationQuery,
        response: { 200: Paginated(ref(CronRun)), ...errorResponses },
      },
    },
    async (request) =>
      listCronRuns(request.ctx, deps(), runsCodec, request.params.key, request.query),
  );

  // --- routines -----------------------------------------------------------------------------

  app.get(
    '/v1/scheduled-tasks',
    {
      config: { permission: 'jobs.read' },
      schema: {
        tags: ['jobs'],
        summary: 'List scheduled tasks',
        response: { 200: Paginated(ref(ScheduledTask)), ...errorResponses },
      },
    },
    async (request) => listScheduledTasks(request.ctx),
  );

  app.post(
    '/v1/scheduled-tasks',
    {
      config: { permission: 'jobs.manage' },
      schema: {
        tags: ['jobs'],
        summary: 'Create a scheduled task',
        body: CreateScheduledTaskBody,
        response: { 201: ref(ScheduledTask), ...errorResponses },
      },
    },
    async (request, reply) => {
      const created = await createScheduledTask(request.ctx, deps(), request.body);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    '/v1/scheduled-tasks/:id',
    {
      config: { permission: 'jobs.manage' },
      schema: {
        tags: ['jobs'],
        summary: 'Update a scheduled task',
        params: IdParams,
        body: UpdateScheduledTaskBody,
        response: { 200: ref(ScheduledTask), ...errorResponses },
      },
    },
    async (request) => updateScheduledTask(request.ctx, deps(), request.params.id, request.body),
  );

  app.delete(
    '/v1/scheduled-tasks/:id',
    {
      config: { permission: 'jobs.manage' },
      schema: {
        tags: ['jobs'],
        summary: 'Delete a scheduled task',
        params: IdParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await deleteScheduledTask(request.ctx, deps(), request.params.id);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/v1/scheduled-tasks/:id/run',
    {
      config: { permission: 'jobs.manage' },
      schema: {
        tags: ['jobs'],
        summary: 'Run a scheduled task now',
        params: IdParams,
        response: { 202: ref(Task), ...errorResponses },
      },
    },
    async (request, reply) => {
      const task = await runScheduledTask(request.ctx, deps(), request.params.id);
      return reply.code(202).send(task);
    },
  );

  // --- tasks --------------------------------------------------------------------------------

  app.get(
    '/v1/task-types',
    {
      config: { permission: 'jobs.read' },
      schema: {
        tags: ['jobs'],
        summary: 'List the task types the caller may run',
        response: { 200: Type.Array(ref(TaskType)), ...errorResponses },
      },
    },
    async (request) => listTaskTypes(request.ctx, deps()),
  );

  app.get(
    '/v1/tasks',
    {
      config: { permission: 'jobs.read' },
      schema: {
        tags: ['jobs'],
        summary: 'List tasks',
        querystring: TaskListQuery,
        response: { 200: Paginated(ref(Task)), ...errorResponses },
      },
    },
    async (request) => listTasks(request.ctx, deps(), taskCodec, request.query),
  );

  app.post(
    '/v1/tasks',
    {
      config: { permission: 'jobs.read' },
      schema: {
        tags: ['jobs'],
        summary: 'Run a task now',
        description: 'Requires the permission of the task type in addition to `jobs.read`.',
        body: RunTaskBody,
        response: { 202: ref(Task), ...errorResponses },
      },
    },
    async (request, reply) => {
      const task = await runTask(request.ctx, deps(), request.body);
      return reply.code(202).send(task);
    },
  );

  app.get(
    '/v1/tasks/:id',
    {
      config: { permission: 'jobs.read' },
      schema: {
        tags: ['jobs'],
        summary: 'Get a task',
        params: IdParams,
        response: { 200: ref(Task), ...errorResponses },
      },
    },
    async (request) => getTask(request.ctx, deps(), request.params.id),
  );

  app.post(
    '/v1/tasks/:id/cancel',
    {
      config: { permission: 'jobs.read' },
      schema: {
        tags: ['jobs'],
        summary: 'Cancel a queued or running task',
        params: IdParams,
        response: { 200: ref(Task), ...errorResponses },
      },
    },
    async (request) => cancelTask(request.ctx, deps(), request.params.id),
  );

  app.get(
    '/v1/tasks/:id/result',
    {
      config: { permission: 'jobs.read' },
      schema: {
        tags: ['jobs'],
        summary: 'Get a download URL for the result file of a task',
        params: IdParams,
        response: { 200: FileUrl, ...errorResponses },
      },
    },
    async (request) => taskResult(request.ctx, deps(), request.params.id),
  );

  // --- overview -----------------------------------------------------------------------------

  app.get(
    '/v1/jobs',
    {
      config: { permission: 'jobs.read' },
      schema: {
        tags: ['jobs'],
        summary: 'Queue statistics and the dead letters of the tenant',
        response: { 200: ref(JobsOverview), ...errorResponses },
      },
    },
    async (request) => overview(deps(), { tenantId: request.ctx.tenant.id }),
  );

  // --- events -------------------------------------------------------------------------------

  app.get(
    '/v1/events',
    {
      config: { session: true },
      schema: {
        tags: ['jobs'],
        summary: 'Server-sent events of the tenant (crons, tasks, settings)',
        querystring: EventsQuery,
        produces: ['text/event-stream'],
        response: { 200: Type.String({ description: 'text/event-stream' }), ...errorResponses },
      },
    },
    async (request, reply) => {
      events.attach(request, reply);
      // The stream owns the socket from here on; Fastify must not send a response.
      return reply;
    },
  );
};

export default jobsRoutes;
