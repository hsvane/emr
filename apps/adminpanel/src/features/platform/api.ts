/**
 * Typed calls of the platform scope (spec §6.5–§6.7, §12.6, §17.3): tenants, their health, the
 * platform schedule of the crons and the dead letters of every tenant. Only the system tenant
 * of a multi-tenant deployment reaches these routes.
 */
import { queryOptions } from '@tanstack/react-query';

import type { components, paths as Paths } from '@mjolnir/api-client';
import type { CronOverrideBody } from '@mjolnir/schemas';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type Tenant = components['schemas']['Tenant'];
export type TenantStatus = Tenant['status'];
export type TenantDbMode = Tenant['dbMode'];
export type TenantMigrationRun = components['schemas']['TenantMigrationRun'];
export type TenantDetail = Awaited<ReturnType<typeof platformApi.tenant>>;
export type TenantsHealth = Awaited<ReturnType<typeof platformApi.health>>;
export type DsnCheckResult = Awaited<ReturnType<typeof platformApi.testDsn>>;
export type ImpersonationStarted = Awaited<ReturnType<typeof platformApi.impersonate>>;
type JsonBody<T> = T extends { requestBody: { content: { 'application/json': infer B } } }
  ? B
  : never;
export type CreateTenantBody = JsonBody<Paths['/platform/tenants']['post']>;
export type UpdateTenantBody = JsonBody<Paths['/platform/tenants/{id}']['patch']>;

export const TENANT_STATUSES: readonly TenantStatus[] = [
  'provisioning',
  'active',
  'suspended',
  'deleting',
  'deleted',
];

export interface TenantFilters {
  status?: TenantStatus | undefined;
  q?: string | undefined;
}

export const platformKeys = {
  all: ['platform'] as const,
  tenants: (filters: TenantFilters) => ['platform', 'tenants', filters] as const,
  tenant: (id: string) => ['platform', 'tenant', id] as const,
  health: ['platform', 'health'] as const,
  crons: ['platform', 'crons'] as const,
  jobs: ['platform', 'jobs'] as const,
};

export function tenantsQuery(filters: TenantFilters) {
  return queryOptions({
    queryKey: platformKeys.tenants(filters),
    queryFn: () =>
      request(
        api.GET('/platform/tenants', {
          params: {
            query: {
              ...(filters.status ? { status: filters.status } : {}),
              ...(filters.q ? { q: filters.q } : {}),
            },
          },
        }),
      ),
  });
}

export function tenantQuery(id: string) {
  return queryOptions({
    queryKey: platformKeys.tenant(id),
    queryFn: () => platformApi.tenant(id),
  });
}

export function tenantsHealthQuery() {
  return queryOptions({
    queryKey: platformKeys.health,
    queryFn: () => platformApi.health(),
  });
}

export function platformCronsQuery() {
  return queryOptions({
    queryKey: platformKeys.crons,
    queryFn: () => request(api.GET('/platform/crons')),
  });
}

export function platformJobsQuery() {
  return queryOptions({
    queryKey: platformKeys.jobs,
    queryFn: () => request(api.GET('/platform/jobs')),
  });
}

const byId = (id: string) => ({ params: { path: { id } } });

export const platformApi = {
  tenant: (id: string) => request(api.GET('/platform/tenants/{id}', byId(id))),
  health: () => request(api.GET('/platform/health/tenants')),
  testDsn: (dsn: string) => request(api.POST('/platform/tenants/test-dsn', { body: { dsn } })),
  create: (body: CreateTenantBody) => request(api.POST('/platform/tenants', { body })),
  update: (id: string, body: UpdateTenantBody) =>
    request(api.PATCH('/platform/tenants/{id}', { ...byId(id), body })),
  remove: (id: string) => request(api.DELETE('/platform/tenants/{id}', byId(id))),
  suspend: (id: string) => request(api.POST('/platform/tenants/{id}/suspend', byId(id))),
  restore: (id: string) => request(api.POST('/platform/tenants/{id}/restore', byId(id))),
  migrate: (id: string) => request(api.POST('/platform/tenants/{id}/migrate', byId(id))),
  retry: (id: string) => request(api.POST('/platform/tenants/{id}/retry', byId(id))),
  abort: (id: string) => request(api.POST('/platform/tenants/{id}/abort', byId(id))),
  impersonate: (id: string, reason: string) =>
    request(api.POST('/platform/tenants/{id}/impersonate', { ...byId(id), body: { reason } })),
  setPlatformCron: (key: string, body: CronOverrideBody) =>
    request(api.PUT('/platform/crons/{key}', { params: { path: { key } }, body })),
  runPlatformCron: (key: string, tenantId?: string) =>
    request(
      api.POST('/platform/crons/{key}/run', {
        params: { path: { key } },
        body: tenantId ? { tenantId } : {},
      }),
    ),
  retryDeadLetter: (id: string) =>
    request(api.POST('/platform/jobs/dead-letters/{id}/retry', byId(id))),
  discardDeadLetter: (id: string) =>
    request(api.POST('/platform/jobs/dead-letters/{id}/discard', byId(id))),
};
