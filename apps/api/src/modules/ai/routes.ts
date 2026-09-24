/**
 * AI routes (spec §11.7)
 *
 * - POST   /v1/ai/run                      Run a task type through the provider (sync or async)
 * - GET    /v1/ai/status                   Effective configuration per capability and budget used
 * - POST   /v1/ai/test                     "Test connection" of one capability (`kind = test`)
 * - GET    /v1/ai/interactions             History (own rows, or every row with `ai.manage`)
 * - GET    /v1/ai/interactions/:id         One interaction
 * - POST   /v1/ai/interactions/:id/feedback  Rating, correction and comment
 * - GET    /v1/ai/lessons                  Learned and hand-written instructions
 * - POST   /v1/ai/lessons                  Create a lesson
 * - PUT    /v1/ai/lessons/:id              Edit a lesson (enable a proposal, fix its wording)
 * - DELETE /v1/ai/lessons/:id              Delete a lesson
 *
 * While the platform switch `platform.ai.enabled` is off every route answers `404`, so an install
 * without AI has no AI surface at all — not even a `403`. The module is always mounted because
 * the switch is a live setting (spec §5.3).
 */

import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import { Id, Paginated } from '@mjolnir/schemas';

import {
  AiFeedbackBody,
  AiInteraction,
  AiInteractionsListQuery,
  AiLesson,
  AiLessonsListQuery,
  AiRunAccepted,
  AiRunResult,
  AiStatus,
  AiTestBody,
  AiTestResult,
  AiUsageDto,
  CreateAiLessonBody,
  RunAiBody,
  UpdateAiLessonBody,
} from './schemas.js';
import {
  createAiLesson,
  deleteAiLesson,
  getAiInteraction,
  giveFeedback,
  interactionCursor,
  lessonCursor,
  listAiInteractions,
  listAiLessons,
  runAi,
  updateAiLesson,
} from './service.js';
import { AppError } from '../../lib/problem.js';
import { errorResponses, ref } from '../../lib/schemas.js';

const IdParams = Type.Object({ id: Id });

/**
 * A provider call costs money and time, so runs and connection tests are capped per tenant and
 * user on top of the global limit (spec §11.7, §14.3).
 */
const RUN_RATE_LIMIT = { max: 60, timeWindow: 60_000 };
const TEST_RATE_LIMIT = { max: 10, timeWindow: 60_000 };

const aiRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { config } = app.apiConfig;
  app.addHook('onRequest', async () => {
    if (!config.AI_ENABLED) throw new AppError({ status: 404, code: 'not_found' });
  });
  app.addSchema(AiUsageDto);
  app.addSchema(AiInteraction);
  app.addSchema(AiLesson);
  app.addSchema(AiStatus);
  app.addSchema(AiRunResult);
  app.addSchema(AiRunAccepted);
  app.addSchema(AiTestResult);

  const interactions = interactionCursor(app.apiConfig.config.SECURITY_STATE_SECRET);
  const lessons = lessonCursor(app.apiConfig.config.SECURITY_STATE_SECRET);

  app.post(
    '/v1/ai/run',
    {
      config: { permission: 'ai.use', rateLimit: RUN_RATE_LIMIT },
      schema: {
        tags: ['ai'],
        summary: 'Run an AI task type; the task type also demands its own permission',
        body: RunAiBody,
        response: {
          200: ref(AiRunResult),
          202: ref(AiRunAccepted),
          ...errorResponses,
        },
      },
    },
    async (request, reply) => {
      const outcome = await runAi(request.ctx, request.body);
      if (outcome.mode === 'async') return reply.code(202).send({ taskId: outcome.taskId });
      return reply.code(200).send({
        result: outcome.result,
        interactionId: outcome.interactionId,
        usage: outcome.usage,
      });
    },
  );

  app.get(
    '/v1/ai/status',
    {
      config: { permission: 'ai.use' },
      schema: {
        tags: ['ai'],
        summary: 'Effective AI configuration for this tenant and principal',
        response: { 200: ref(AiStatus), ...errorResponses },
      },
    },
    async (request) => request.ctx.ai.status(),
  );

  app.post(
    '/v1/ai/test',
    {
      config: { permission: 'ai.manage', rateLimit: TEST_RATE_LIMIT },
      schema: {
        tags: ['ai'],
        summary: 'Test the connection of one capability',
        body: AiTestBody,
        response: { 200: ref(AiTestResult), ...errorResponses },
      },
    },
    // A failed test is an answer, not an error: the runner reports it in `ok`/`errorCode`.
    async (request) => request.ctx.ai.test(request.body.capability),
  );

  app.get(
    '/v1/ai/interactions',
    {
      config: { permission: 'ai.use' },
      schema: {
        tags: ['ai'],
        summary: 'List AI interactions (own ones; every one with ai.manage)',
        querystring: AiInteractionsListQuery,
        response: { 200: Paginated(ref(AiInteraction)), ...errorResponses },
      },
    },
    async (request) => listAiInteractions(request.ctx, interactions, request.query),
  );

  app.get(
    '/v1/ai/interactions/:id',
    {
      config: { permission: 'ai.use' },
      schema: {
        tags: ['ai'],
        summary: 'Get one AI interaction',
        params: IdParams,
        response: { 200: ref(AiInteraction), ...errorResponses },
      },
    },
    async (request) => getAiInteraction(request.ctx, request.params.id),
  );

  app.post(
    '/v1/ai/interactions/:id/feedback',
    {
      config: { permission: 'ai.use' },
      schema: {
        tags: ['ai'],
        summary: 'Rate an interaction and correct its answer',
        params: IdParams,
        body: AiFeedbackBody,
        response: { 200: ref(AiInteraction), ...errorResponses },
      },
    },
    async (request) => giveFeedback(request.ctx, request.params.id, request.body),
  );

  app.get(
    '/v1/ai/lessons',
    {
      config: { permission: 'ai.manage' },
      schema: {
        tags: ['ai'],
        summary: 'List lessons, proposed and hand-written',
        querystring: AiLessonsListQuery,
        response: { 200: Paginated(ref(AiLesson)), ...errorResponses },
      },
    },
    async (request) => listAiLessons(request.ctx, lessons, request.query),
  );

  app.post(
    '/v1/ai/lessons',
    {
      config: { permission: 'ai.manage' },
      schema: {
        tags: ['ai'],
        summary: 'Create a lesson',
        body: CreateAiLessonBody,
        response: { 201: ref(AiLesson), ...errorResponses },
      },
    },
    async (request, reply) => {
      const lesson = await createAiLesson(request.ctx, request.body);
      return reply.code(201).send(lesson);
    },
  );

  app.put(
    '/v1/ai/lessons/:id',
    {
      config: { permission: 'ai.manage' },
      schema: {
        tags: ['ai'],
        summary: 'Edit a lesson, or enable a proposed one',
        params: IdParams,
        body: UpdateAiLessonBody,
        response: { 200: ref(AiLesson), ...errorResponses },
      },
    },
    async (request) => updateAiLesson(request.ctx, request.params.id, request.body),
  );

  app.delete(
    '/v1/ai/lessons/:id',
    {
      config: { permission: 'ai.manage' },
      schema: {
        tags: ['ai'],
        summary: 'Delete a lesson',
        params: IdParams,
        response: { 204: Type.Null(), ...errorResponses },
      },
    },
    async (request, reply) => {
      await deleteAiLesson(request.ctx, request.params.id);
      return reply.code(204).send(null);
    },
  );
};

export default aiRoutes;
