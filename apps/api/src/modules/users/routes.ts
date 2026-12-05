/**
 * `/v1/users` (spec §11.1): cursor-paginated listing with search, detail, direct creation with a
 * password, edits (profile, status, roles), setting the password, the user's sessions and force
 * logout. Reads need `users.read`, writes `users.write` (creation and passwords also a step-up);
 * sessions (IP and browser of each device) need `users.write` too. Avatars (multipart upload,
 * removal) exist for any user under `users.write` and for the caller's own under `/auth/me`.
 */
import multipart from '@fastify/multipart';
import type {
  FastifyPluginAsyncTypebox,
  TypeBoxTypeProvider,
} from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import {
  Avatar,
  CreateUserBody,
  Id,
  ListUsersQuery,
  Paginated,
  SessionSummary,
  SetUserPasswordBody,
  UpdateUserBody,
  UserWithRoles,
} from '@mjolnir/schemas';

import { removeAvatar, setAvatar } from './avatar.js';
import {
  create,
  forceLogout,
  get,
  list,
  listUserSessions,
  revokeUserSession,
  setPassword,
  update,
  usersCursor,
} from './service.js';
import type { RequestContext } from '../../lib/context.js';
import { AppError } from '../../lib/problem.js';
import { errorResponses, NoContent, ref } from '../../lib/schemas.js';
import { fileUrlDeps, MAX_UPLOAD_CEILING_BYTES } from '../files/service.js';

const IdParams = Type.Object({ id: Id });
const SessionParams = Type.Object({ id: Id, sessionId: Id });

const usersRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.addSchema(UserWithRoles);
  const cursor = usersCursor(app.apiConfig.config.SECURITY_STATE_SECRET);
  const urls = fileUrlDeps(app.apiConfig.config);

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
    async (request) => list(request, cursor, urls, request.query),
  );

  app.post(
    '/v1/users',
    {
      config: { permission: 'users.write' },
      schema: {
        tags: ['users'],
        summary: 'Create a user with a password, without an invitation (needs a step-up)',
        body: CreateUserBody,
        response: { 201: ref(UserWithRoles), ...errorResponses },
      },
    },
    async (request, reply) => reply.code(201).send(await create(request, request.body)),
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
    async (request) => get(request, urls, request.params.id),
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
    async (request) => update(app, request, urls, request.params.id, request.body),
  );

  app.put(
    '/v1/users/:id/password',
    {
      config: { permission: 'users.write' },
      schema: {
        tags: ['users'],
        summary: "Set a user's password and end their sessions (needs a step-up)",
        params: IdParams,
        body: SetUserPasswordBody,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await setPassword(app, request, request.params.id, request.body);
      return reply.code(204).send(null);
    },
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

  // Multipart is registered in this child scope only, so every other route keeps the JSON body
  // limit of the server (as in the files module).
  await app.register(async (instance) => {
    const scope = instance.withTypeProvider<TypeBoxTypeProvider>();
    await scope.register(multipart, {
      limits: { fileSize: MAX_UPLOAD_CEILING_BYTES, files: 1, fields: 8 },
    });
    scope.addSchema(Avatar);

    scope.put(
      '/v1/users/:id/avatar',
      {
        config: { permission: 'users.write' },
        schema: {
          tags: ['users'],
          summary: "Set a user's avatar (multipart/form-data: `file`, a PNG, JPEG, GIF or WebP)",
          consumes: ['multipart/form-data'],
          params: IdParams,
          response: { 200: ref(Avatar), ...errorResponses },
        },
      },
      async (request) => setAvatar(request, urls, request.params.id),
    );

    scope.delete(
      '/v1/users/:id/avatar',
      {
        config: { permission: 'users.write' },
        schema: {
          tags: ['users'],
          summary: "Remove a user's avatar",
          params: IdParams,
          response: { 204: NoContent, ...errorResponses },
        },
      },
      async (request, reply) => {
        await removeAvatar(request.ctx, request.params.id);
        return reply.code(204).send(null);
      },
    );

    scope.put(
      '/auth/me/avatar',
      {
        config: { session: true },
        schema: {
          tags: ['auth'],
          summary: 'Set the current user avatar (multipart/form-data: `file`)',
          consumes: ['multipart/form-data'],
          response: { 200: ref(Avatar), ...errorResponses },
        },
      },
      async (request) => setAvatar(request, urls, ownUserId(request.ctx.principal)),
    );

    scope.delete(
      '/auth/me/avatar',
      {
        config: { session: true },
        schema: {
          tags: ['auth'],
          summary: 'Remove the current user avatar',
          response: { 204: NoContent, ...errorResponses },
        },
      },
      async (request, reply) => {
        await removeAvatar(request.ctx, ownUserId(request.ctx.principal));
        return reply.code(204).send(null);
      },
    );
  });
};

/** Support sessions (spec §6.7) have no tenant user, so no avatar of their own. */
function ownUserId(principal: RequestContext['principal']): string {
  if (principal.kind !== 'user') {
    throw new AppError({ status: 403, code: 'forbidden', detail: 'a user session is required' });
  }
  return principal.id;
}

export default usersRoutes;
