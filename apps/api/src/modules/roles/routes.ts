/**
 * `/v1/roles` (spec §11.2): CRUD with permission lists. Permission `roles.manage` on writes;
 * reads need `users.read`, since the users pages show role names (there is no `roles.read`).
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import { CreateRoleBody, Id, Role, UpdateRoleBody } from '@mjolnir/schemas';

import { create, get, list, remove, update } from './service.js';
import { errorResponses, NoContent, ref } from '../../lib/schemas.js';

const IdParams = Type.Object({ id: Id });

const rolesRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.get(
    '/v1/roles',
    {
      config: { permission: 'users.read' },
      schema: {
        tags: ['roles'],
        summary: 'List roles',
        response: { 200: Type.Array(ref(Role)), ...errorResponses },
      },
    },
    async (request) => list(request),
  );

  app.get(
    '/v1/roles/:id',
    {
      config: { permission: 'users.read' },
      schema: {
        tags: ['roles'],
        summary: 'Get a role',
        params: IdParams,
        response: { 200: ref(Role), ...errorResponses },
      },
    },
    async (request) => get(request, request.params.id),
  );

  app.post(
    '/v1/roles',
    {
      config: { permission: 'roles.manage' },
      schema: {
        tags: ['roles'],
        summary: 'Create a role',
        body: CreateRoleBody,
        response: { 201: ref(Role), ...errorResponses },
      },
    },
    async (request, reply) => reply.code(201).send(await create(request, request.body)),
  );

  app.patch(
    '/v1/roles/:id',
    {
      config: { permission: 'roles.manage' },
      schema: {
        tags: ['roles'],
        summary: 'Update a role',
        params: IdParams,
        body: UpdateRoleBody,
        response: { 200: ref(Role), ...errorResponses },
      },
    },
    async (request) => update(request, request.params.id, request.body),
  );

  app.delete(
    '/v1/roles/:id',
    {
      config: { permission: 'roles.manage' },
      schema: {
        tags: ['roles'],
        summary: 'Delete a role',
        params: IdParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await remove(request, request.params.id);
      return reply.code(204).send(null);
    },
  );
};

export default rolesRoutes;
