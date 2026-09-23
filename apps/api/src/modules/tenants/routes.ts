/**
 * `/platform/tenants/*` and `/platform/health/tenants` (spec §6.5, §6.6, §17.3). Registered only
 * in multi-tenant mode (`server.ts`): the system tenant manages the others from here.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import { Tenant } from '@mjolnir/schemas';

import {
  CreateTenantBody,
  DsnCheckResult,
  ImpersonateBody,
  ImpersonationStarted,
  TenantDetail,
  TenantIdParams,
  TenantsHealth,
  TenantsQuery,
  TestDsnBody,
  UpdateTenantBody,
} from './schemas.js';
import {
  abortProvisioning,
  createTenant,
  deleteTenant,
  getTenant,
  impersonate,
  listTenants,
  migrateTenant,
  restoreTenant,
  retryProvisioning,
  suspendTenant,
  tenantsHealth,
  testDsn,
  updateTenant,
  type TenantsDeps,
} from './service.js';
import { AppError } from '../../lib/problem.js';
import { errorResponses, ref } from '../../lib/schemas.js';

const tenantsRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { config } = app.apiConfig;
  let cached: TenantsDeps | null = null;
  const deps = (): TenantsDeps => {
    if (cached) return cached;
    if (!app.data || !app.sessions)
      throw new AppError({ status: 503, code: 'service_unavailable' });
    const built: TenantsDeps = {
      config,
      data: app.data,
      stores: app.stores,
      sessions: app.sessions,
      cookies: app.cookies,
      log: app.loggers.logger.child({ module: 'tenants' }),
    };
    cached = built;
    return built;
  };
  const detail = { 200: TenantDetail, ...errorResponses };
  const accepted = { 202: TenantDetail, ...errorResponses };

  app.get(
    '/platform/tenants',
    {
      config: { permission: 'platform.tenants.read' },
      schema: {
        tags: ['platform'],
        summary: 'List tenants',
        querystring: TenantsQuery,
        response: { 200: Type.Array(ref(Tenant)), ...errorResponses },
      },
    },
    async (request) => listTenants(request, request.query),
  );

  app.post(
    '/platform/tenants',
    {
      config: { permission: 'platform.tenants.provision' },
      schema: {
        tags: ['platform'],
        summary: 'Create a tenant and start provisioning it',
        body: CreateTenantBody,
        response: accepted,
      },
    },
    async (request, reply) =>
      reply.code(202).send(await createTenant(deps(), request, request.body)),
  );

  app.post(
    '/platform/tenants/test-dsn',
    {
      config: { permission: 'platform.tenants.provision' },
      schema: {
        tags: ['platform'],
        summary: 'Check an external DSN before creating a tenant with it',
        body: TestDsnBody,
        response: { 200: DsnCheckResult, ...errorResponses },
      },
    },
    async (request) => testDsn(deps(), request.body),
  );

  app.get(
    '/platform/tenants/:id',
    {
      config: { permission: 'platform.tenants.read' },
      schema: {
        tags: ['platform'],
        summary: 'Tenant detail with its migration runs',
        params: TenantIdParams,
        response: detail,
      },
    },
    async (request) => getTenant(request, request.params.id),
  );

  app.patch(
    '/platform/tenants/:id',
    {
      config: { permission: 'platform.tenants.write' },
      schema: {
        tags: ['platform'],
        summary: 'Update the name, default locale or read-only DSN of a tenant',
        params: TenantIdParams,
        body: UpdateTenantBody,
        response: detail,
      },
    },
    async (request) => updateTenant(deps(), request, request.params.id, request.body),
  );

  app.delete(
    '/platform/tenants/:id',
    {
      config: { permission: 'platform.tenants.delete' },
      schema: {
        tags: ['platform'],
        summary: 'Soft-delete a tenant; its database is dropped 30 days later',
        params: TenantIdParams,
        response: detail,
      },
    },
    async (request) => deleteTenant(deps(), request, request.params.id),
  );

  app.post(
    '/platform/tenants/:id/suspend',
    {
      config: { permission: 'platform.tenants.write' },
      schema: {
        tags: ['platform'],
        summary: 'Suspend a tenant: sessions revoked, crons stopped',
        params: TenantIdParams,
        response: detail,
      },
    },
    async (request) => suspendTenant(deps(), request, request.params.id),
  );

  app.post(
    '/platform/tenants/:id/restore',
    {
      config: { permission: 'platform.tenants.write' },
      schema: {
        tags: ['platform'],
        summary: 'Restore a suspended or deleting tenant',
        params: TenantIdParams,
        response: detail,
      },
    },
    async (request) => restoreTenant(deps(), request, request.params.id),
  );

  app.post(
    '/platform/tenants/:id/migrate',
    {
      config: { permission: 'platform.migrations.run' },
      schema: {
        tags: ['platform'],
        summary: 'Run pending migrations on the tenant database',
        params: TenantIdParams,
        response: accepted,
      },
    },
    async (request, reply) =>
      reply.code(202).send(await migrateTenant(deps(), request, request.params.id)),
  );

  app.post(
    '/platform/tenants/:id/retry',
    {
      config: { permission: 'platform.tenants.provision' },
      schema: {
        tags: ['platform'],
        summary: 'Retry provisioning from the failed step',
        params: TenantIdParams,
        response: accepted,
      },
    },
    async (request, reply) =>
      reply.code(202).send(await retryProvisioning(deps(), request, request.params.id)),
  );

  app.post(
    '/platform/tenants/:id/abort',
    {
      config: { permission: 'platform.tenants.provision' },
      schema: {
        tags: ['platform'],
        summary: 'Abort a failed provisioning and deprovision what was created',
        params: TenantIdParams,
        response: accepted,
      },
    },
    async (request, reply) =>
      reply.code(202).send(await abortProvisioning(deps(), request, request.params.id)),
  );

  app.post(
    '/platform/tenants/:id/impersonate',
    {
      config: { permission: 'platform.tenants.impersonate' },
      schema: {
        tags: ['platform'],
        summary: 'Open a support session inside the tenant (step-up within 5 minutes)',
        params: TenantIdParams,
        body: ImpersonateBody,
        response: { 201: ImpersonationStarted, ...errorResponses },
      },
    },
    async (request, reply) => {
      const started = await impersonate(deps(), request, reply, request.params.id, request.body);
      return reply.code(201).send(started);
    },
  );

  app.get(
    '/platform/health/tenants',
    {
      config: { permission: 'platform.tenants.read' },
      schema: {
        tags: ['platform'],
        summary: 'Database reachability and schema version of every tenant',
        response: { 200: TenantsHealth, ...errorResponses },
      },
    },
    async (request) => tenantsHealth(deps(), request),
  );
};

export default tenantsRoutes;
