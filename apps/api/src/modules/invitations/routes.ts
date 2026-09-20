/**
 * `/v1/invitations` (spec §11.1): create (sends the email), list and revoke. The public accept
 * route lives under `/auth/invitations/accept` (auth module).
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import { CreateInvitationBody, Id, Invitation } from '@mjolnir/schemas';

import { createInvitation, listInvitations, revokeInvitation } from './service.js';
import { errorResponses, NoContent, ref } from '../../lib/schemas.js';
import { authDeps } from '../auth/service.js';

const IdParams = Type.Object({ id: Id });

const invitationsRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.get(
    '/v1/invitations',
    {
      config: { permission: 'users.read' },
      schema: {
        tags: ['invitations'],
        summary: 'List invitations',
        response: { 200: Type.Array(ref(Invitation)), ...errorResponses },
      },
    },
    async (request) => listInvitations(request),
  );

  app.post(
    '/v1/invitations',
    {
      config: { permission: 'users.write', rateLimit: { max: 30, timeWindow: 60_000 } },
      schema: {
        tags: ['invitations'],
        summary: 'Invite a user by email',
        body: CreateInvitationBody,
        response: { 201: ref(Invitation), ...errorResponses },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await createInvitation(authDeps(app), request, request.body)),
  );

  app.delete(
    '/v1/invitations/:id',
    {
      config: { permission: 'users.write' },
      schema: {
        tags: ['invitations'],
        summary: 'Revoke a pending invitation',
        params: IdParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await revokeInvitation(request, request.params.id);
      return reply.code(204).send(null);
    },
  );
};

export default invitationsRoutes;
