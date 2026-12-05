/** Typed calls of the Admin pages: organizations, catalogs, protocols, follow-up rules, specialties. */
import { queryOptions } from '@tanstack/react-query';

import type { components } from '@mjolnir/api-client';
import type {
  CatalogEntryBody,
  CatalogName,
  FollowupRule,
  FollowupRulesBody,
  ProtocolBody,
  ProtocolStep,
  OrganizationMember,
  UpdateCatalogEntryBody,
} from '@mjolnir/schemas';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type { FollowupRule, OrganizationMember, ProtocolStep };
export type Organization = components['schemas']['Organization'];
export type CatalogEntry = components['schemas']['CatalogEntry'];

export type OrganizationValues = Omit<Organization, 'id' | 'linkedOrganizationIds'>;

export const adminKeys = {
  members: (id: string) => ['admin', 'members', id] as const,
  catalogAll: (catalog: CatalogName, organizationId?: string) =>
    ['admin', 'catalog', catalog, organizationId ?? null] as const,
  protocol: (organizationId: string) => ['admin', 'protocol', organizationId] as const,
  followup: (organizationId: string) => ['admin', 'followup', organizationId] as const,
  specialties: (userId: string) => ['admin', 'specialties', userId] as const,
  userSearch: (q: string) => ['admin', 'user-search', q] as const,
};

export function membersQuery(id: string) {
  return queryOptions({
    queryKey: adminKeys.members(id),
    queryFn: () => request(api.GET('/v1/organizations/{id}/members', { params: { path: { id } } })),
  });
}

export function userSearchQuery(q: string) {
  return queryOptions({
    queryKey: adminKeys.userSearch(q),
    queryFn: () =>
      request(api.GET('/v1/users', { params: { query: { limit: 20, ...(q ? { q } : {}) } } })),
  });
}

/** Every entry of a catalog, active or not (the shared `catalogQuery` is what the forms use). */
export function catalogAdminQuery(catalog: CatalogName, organizationId?: string) {
  return queryOptions({
    queryKey: adminKeys.catalogAll(catalog, organizationId),
    queryFn: () =>
      request(
        api.GET('/v1/catalogs/{catalog}', {
          params: { path: { catalog }, query: organizationId ? { organizationId } : {} },
        }),
      ),
  });
}

export function protocolQuery(organizationId: string) {
  return queryOptions({
    queryKey: adminKeys.protocol(organizationId),
    queryFn: () => request(api.GET('/v1/protocols', { params: { query: { organizationId } } })),
  });
}

export function followupQuery(organizationId: string) {
  return queryOptions({
    queryKey: adminKeys.followup(organizationId),
    queryFn: () =>
      request(api.GET('/v1/followup-rules', { params: { query: { organizationId } } })),
  });
}

export function specialtiesQuery(userId: string) {
  return queryOptions({
    queryKey: adminKeys.specialties(userId),
    queryFn: () =>
      request(api.GET('/v1/users/{id}/specialties', { params: { path: { id: userId } } })),
  });
}

export const adminApi = {
  createOrganization: (body: OrganizationValues) =>
    request(api.POST('/v1/organizations', { body })),
  updateOrganization: (id: string, body: Partial<OrganizationValues>) =>
    request(api.PATCH('/v1/organizations/{id}', { params: { path: { id } }, body })),
  setLinks: (id: string, organizationIds: string[]) =>
    request(
      api.PUT('/v1/organizations/{id}/links', {
        params: { path: { id } },
        body: { organizationIds },
      }),
    ),
  addMember: (id: string, userId: string) =>
    request(
      api.PUT('/v1/organizations/{id}/members/{userId}', { params: { path: { id, userId } } }),
    ),
  removeMember: (id: string, userId: string) =>
    request(
      api.DELETE('/v1/organizations/{id}/members/{userId}', { params: { path: { id, userId } } }),
    ),
  createEntry: (catalog: CatalogName, body: CatalogEntryBody) =>
    request(api.POST('/v1/catalogs/{catalog}', { params: { path: { catalog } }, body })),
  updateEntry: (catalog: CatalogName, id: string, body: UpdateCatalogEntryBody) =>
    request(api.PATCH('/v1/catalogs/{catalog}/{id}', { params: { path: { catalog, id } }, body })),
  setProtocol: (body: ProtocolBody) => request(api.PUT('/v1/protocols', { body })),
  setFollowup: (body: FollowupRulesBody) => request(api.PUT('/v1/followup-rules', { body })),
  setSpecialties: (userId: string, specialties: string[]) =>
    request(
      api.PUT('/v1/users/{id}/specialties', {
        params: { path: { id: userId } },
        body: { specialties },
      }),
    ),
};
