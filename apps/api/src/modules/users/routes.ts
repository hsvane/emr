/**
 * `/v1/users` (spec §11.1): cursor-paginated listing with search, detail, edits (profile, status,
 * roles), the user's sessions and force logout. Reads need `users.read`, writes `users.write`;
 * sessions (IP and browser of each device) need `users.write` too.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import {
  Id,
  ListUsersQuery,
  Paginated,
  SessionSummary,
  UpdateUserBody,
  UserWithRoles,
} from '@mjolnir/schemas';

import {
  forceLogout,
  get,
  list,
  listUserSessions,
  revokeUserSession,
  update,
  usersCursor,
} from './service.js';
import { errorResponses, NoContent, ref } from '../../lib/schemas.js';

const IdParams = Type.Object({ id: Id });
const SessionParams = Type.Object({ id: Id, sessionId: Id });

const usersRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.addSchema(UserWithRoles);
  const cursor = usersCursor(app.apiConfig.config.SECURITY_STATE_SECRET);

  app.get(
    '/v1/users',
    {
      config: { permission: 'users.read' },
      schema: {
        tags: ['users'],
        summary: 'List users',
        querystring: ListUsersQuery,
        response: { 200: Paginated(ref(UserWithRoles)), ...errorResponses },
      },
    },
    async (request) => list(request, cursor, request.query),
  );

  app.get(
    '/v1/users/:id',
    {
      config: { permission: 'users.read' },
      schema: {
        tags: ['users'],
        summary: 'Get a user',
        params: IdParams,
        response: { 200: ref(UserWithRoles), ...errorResponses },
      },
    },
    async (request) => get(request, request.params.id),
  );

  app.patch(
    '/v1/users/:id',
    {
      config: { permission: 'users.write' },
      schema: {
        tags: ['users'],
        summary: 'Update a user (profile, status, roles)',
        params: IdParams,
        body: UpdateUserBody,
        response: { 200: ref(UserWithRoles), ...errorResponses },
      },
    },
    async (request) => update(app, request, request.params.id, request.body),
  );

  app.get(
    '/v1/users/:id/sessions',
    {
      config: { permission: 'users.write' },
      schema: {
        tags: ['users'],
        summary: "List a user's active sessions",
        params: IdParams,
        response: { 200: Type.Array(ref(SessionSummary)), ...errorResponses },
      },
    },
    async (request) => listUserSessions(app, request, request.params.id),
  );

  app.delete(
    '/v1/users/:id/sessions/:sessionId',
    {
      config: { permission: 'users.write' },
      schema: {
        tags: ['users'],
        summary: 'Sign a user out of one device',
        params: SessionParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await revokeUserSession(app, request, request.params.id, request.params.sessionId);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/v1/users/:id/logout',
    {
      config: { permission: 'users.write' },
      schema: {
        tags: ['users'],
        summary: 'Revoke every session of a user',
        params: IdParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await forceLogout(app, request, request.params.id);
      return reply.code(204).send(null);
    },
  );
};

export default usersRoutes;
