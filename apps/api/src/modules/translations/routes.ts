/**
 * Translation routes (spec §15.4)
 *
 * - POST /v1/translations/:entityType/:entityId/:field   Translate on demand (cached for everyone)
 * - PUT  /v1/translations/:entityType/:entityId/:field   Submit a reviewed translation
 * - GET  /v1/translations/review-queue                   Translations next to their originals
 * - POST /v1/translations/health                         "Test connection" of the effective provider
 *
 * The on-demand route is not tied to one module, so its static policy is `session`; the handler
 * requires the permission that reads the entity (`inbox.read` for messages and contacts) from the
 * translatable registry before it reveals or requests anything.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';

import {
  Paginated,
  RequestTranslationBody,
  ReviewQueueItem,
  ReviewQueueQuery,
  ReviewTranslationBody,
  Translation,
  TranslationHealth,
  TranslationParams,
} from '@mjolnir/schemas';

import {
  providerHealth,
  requestTranslation,
  reviewQueue,
  reviewQueueCursor,
  reviewTranslation,
  type TranslationDeps,
} from './service.js';
import { errorResponses, ref } from '../../lib/schemas.js';

/** A provider call costs money and time: capped per user on top of the tenant window. */
const REQUEST_RATE_LIMIT = { max: 60, timeWindow: 60_000 };
const HEALTH_RATE_LIMIT = { max: 10, timeWindow: 60_000 };

const translationRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.addSchema(Translation);
  app.addSchema(ReviewQueueItem);
  app.addSchema(TranslationHealth);

  const deps = (): TranslationDeps => ({
    config: app.apiConfig.config,
    rateLimit: app.rateLimitStore,
  });
  const codec = reviewQueueCursor(app.apiConfig.config.SECURITY_STATE_SECRET);

  app.get(
    '/v1/translations/review-queue',
    {
      config: { permission: 'translations.review' },
      schema: {
        tags: ['translations'],
        summary: 'Translations with their current original, for review',
        querystring: ReviewQueueQuery,
        response: { 200: Paginated(ref(ReviewQueueItem)), ...errorResponses },
      },
    },
    async (request) => reviewQueue(request.ctx, codec, request.query),
  );

  app.post(
    '/v1/translations/health',
    {
      config: { permission: 'settings.write', rateLimit: HEALTH_RATE_LIMIT },
      schema: {
        tags: ['translations'],
        summary: 'Check that the effective translation provider answers',
        response: { 200: ref(TranslationHealth), ...errorResponses },
      },
    },
    async (request) => providerHealth(request.ctx, app.apiConfig.config),
  );

  app.post(
    '/v1/translations/:entityType/:entityId/:field',
    {
      config: { session: true, rateLimit: REQUEST_RATE_LIMIT },
      schema: {
        tags: ['translations'],
        summary: 'Translate a field on demand; the result is cached for every viewer',
        params: TranslationParams,
        body: RequestTranslationBody,
        response: { 200: ref(Translation), ...errorResponses },
      },
    },
    async (request) =>
      requestTranslation(request.ctx, deps(), request.params, request.body.targetLocale),
  );

  app.put(
    '/v1/translations/:entityType/:entityId/:field',
    {
      config: { permission: 'translations.review' },
      schema: {
        tags: ['translations'],
        summary: 'Submit a reviewed translation',
        params: TranslationParams,
        body: ReviewTranslationBody,
        response: { 200: ref(Translation), ...errorResponses },
      },
    },
    async (request) => reviewTranslation(request.ctx, deps(), request.params, request.body),
  );
};

export default translationRoutes;
