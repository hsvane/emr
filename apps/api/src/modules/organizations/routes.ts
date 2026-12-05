/**
 * `/v1/me/emr`, `/v1/organizations`, `/v1/users/:id/specialties`, `/v1/catalogs`, `/v1/icd10`
 * (plan/14).
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import {
  CatalogEntry,
  CatalogEntryBody,
  EmrMe,
  Icd10Code,
  Id,
  Organization,
  OrganizationBody,
  OrganizationLinksBody,
  OrganizationMember,
  SpecialtiesBody,
  UpdateCatalogEntryBody,
  UpdateOrganizationBody,
} from '@mjolnir/schemas';

import * as service from './service.js';
import { errorResponses, NoContent, ref } from '../../lib/schemas.js';

const IdParams = Type.Object({ id: Id });
const MemberParams = Type.Object({ id: Id, userId: Id });
const CatalogParams = Type.Object({ catalog: Type.String({ maxLength: 32 }) });
const CatalogEntryParams = Type.Object({ catalog: Type.String({ maxLength: 32 }), id: Id });
const tags = ['organizations'];

const organizationsRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.get(
    '/v1/me/emr',
    {
      config: { session: true },
      schema: {
        tags,
        summary: 'Organizations in scope and own specialties',
        response: { 200: EmrMe, ...errorResponses },
      },
    },
    async (request) => service.me(request),
  );

  app.get(
    '/v1/organizations',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Organizations in scope',
        response: { 200: Type.Array(ref(Organization)), ...errorResponses },
      },
    },
    async (request) => service.list(request),
  );

  app.get(
    '/v1/organizations/:id',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Get an organization',
        params: IdParams,
        response: { 200: ref(Organization), ...errorResponses },
      },
    },
    async (request) => service.get(request, request.params.id),
  );

  app.post(
    '/v1/organizations',
    {
      config: { permission: 'organizations.manage' },
      schema: {
        tags,
        summary: 'Create an organization',
        body: OrganizationBody,
        response: { 201: ref(Organization), ...errorResponses },
      },
    },
    async (request, reply) => reply.code(201).send(await service.create(request, request.body)),
  );

  app.patch(
    '/v1/organizations/:id',
    {
      config: { permission: 'organizations.manage' },
      schema: {
        tags,
        summary: 'Update an organization',
        params: IdParams,
        body: UpdateOrganizationBody,
        response: { 200: ref(Organization), ...errorResponses },
      },
    },
    async (request) => service.update(request, request.params.id, request.body),
  );

  app.put(
    '/v1/organizations/:id/links',
    {
      config: { permission: 'organizations.manage' },
      schema: {
        tags,
        summary: 'Replace partner links',
        params: IdParams,
        body: OrganizationLinksBody,
        response: { 200: ref(Organization), ...errorResponses },
      },
    },
    async (request) => service.setLinks(request, request.params.id, request.body.organizationIds),
  );

  app.get(
    '/v1/organizations/:id/members',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Members of an organization',
        params: IdParams,
        response: { 200: Type.Array(OrganizationMember), ...errorResponses },
      },
    },
    async (request) => service.members(request, request.params.id),
  );

  app.put(
    '/v1/organizations/:id/members/:userId',
    {
      config: { permission: 'organizations.manage' },
      schema: {
        tags,
        summary: 'Add a member',
        params: MemberParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await service.putMember(request, request.params.id, request.params.userId);
      return reply.code(204).send(null);
    },
  );

  app.delete(
    '/v1/organizations/:id/members/:userId',
    {
      config: { permission: 'organizations.manage' },
      schema: {
        tags,
        summary: 'Remove a member',
        params: MemberParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await service.deleteMember(request, request.params.id, request.params.userId);
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/v1/users/:id/specialties',
    {
      config: { permission: 'users.read' },
      schema: {
        tags,
        summary: 'Specialties of a user',
        params: IdParams,
        response: { 200: SpecialtiesBody, ...errorResponses },
      },
    },
    async (request) => ({ specialties: await service.getSpecialties(request, request.params.id) }),
  );

  app.put(
    '/v1/users/:id/specialties',
    {
      config: { permission: 'users.write' },
      schema: {
        tags,
        summary: 'Replace the specialties of a user',
        params: IdParams,
        body: SpecialtiesBody,
        response: { 200: SpecialtiesBody, ...errorResponses },
      },
    },
    async (request) => ({
      specialties: await service.setSpecialties(
        request,
        request.params.id,
        request.body.specialties,
      ),
    }),
  );

  app.get(
    '/v1/catalogs/:catalog',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Entries of a reference catalog',
        params: CatalogParams,
        querystring: Type.Object({ organizationId: Type.Optional(Id) }),
        response: { 200: Type.Array(ref(CatalogEntry)), ...errorResponses },
      },
    },
    async (request) =>
      service.catalog(request, request.params.catalog, request.query.organizationId),
  );

  app.post(
    '/v1/catalogs/:catalog',
    {
      config: { permission: 'catalogs.manage' },
      schema: {
        tags,
        summary: 'Add a catalog entry',
        params: CatalogParams,
        body: CatalogEntryBody,
        response: { 201: ref(CatalogEntry), ...errorResponses },
      },
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(await service.createEntry(request, request.params.catalog, request.body)),
  );

  app.patch(
    '/v1/catalogs/:catalog/:id',
    {
      config: { permission: 'catalogs.manage' },
      schema: {
        tags,
        summary: 'Update a catalog entry',
        params: CatalogEntryParams,
        body: UpdateCatalogEntryBody,
        response: { 200: ref(CatalogEntry), ...errorResponses },
      },
    },
    async (request) =>
      service.updateEntry(request, request.params.catalog, request.params.id, request.body),
  );

  app.get(
    '/v1/icd10',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Search ICD-10-CM codes',
        querystring: Type.Object({
          q: Type.Optional(Type.String({ maxLength: 120 })),
          limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, default: 20 })),
        }),
        response: { 200: Type.Array(Icd10Code), ...errorResponses },
      },
    },
    async (request) => service.icd10(request, request.query.q, request.query.limit ?? 20),
  );
};

export default organizationsRoutes;
