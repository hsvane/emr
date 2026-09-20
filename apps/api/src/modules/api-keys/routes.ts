/**
 * `/v1/api-keys` (spec §9.5): list, create (returns the key once) and revoke. All routes need
 * `apikeys.manage`; create and revoke additionally require a recent step-up.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import { ApiKey, CreateApiKeyBody, CreatedApiKey, Id } from '@mjolnir/schemas';

import { create, list, revoke } from './service.js';
import { errorResponses, NoContent, ref } from '../../lib/schemas.js';

const IdParams = Type.Object({ id: Id });

const apiKeysRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.addSchema(CreatedApiKey);
  const prefix = app.apiConfig.config.SECURITY_API_KEY_PREFIX;

  app.get(
    '/v1/api-keys',
    {
      config: { permission: 'apikeys.manage' },
      schema: {
        tags: ['api-keys'],
        summary: 'List API keys',
        response: { 200: Type.Array(ref(ApiKey)), ...errorResponses },
      },
    },
    async (request) => list(request),
  );

  app.post(
    '/v1/api-keys',
    {
      config: { permission: 'apikeys.manage' },
      schema: {
        tags: ['api-keys'],
        summary: 'Create an API key (the key is returned only in this response)',
        body: CreateApiKeyBody,
        response: { 201: ref(CreatedApiKey), ...errorResponses },
      },
    },
    async (request, reply) => reply.code(201).send(await create(request, prefix, request.body)),
  );

  app.delete(
    '/v1/api-keys/:id',
    {
      config: { permission: 'apikeys.manage' },
      schema: {
        tags: ['api-keys'],
        summary: 'Revoke an API key',
        params: IdParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await revoke(request, request.params.id);
      return reply.code(204).send(null);
    },
  );
};

export default apiKeysRoutes;
