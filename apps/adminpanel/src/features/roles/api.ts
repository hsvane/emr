/** Typed calls of `/v1/roles` (spec §11.2). */
import { queryOptions } from '@tanstack/react-query';

import type { components } from '@mjolnir/api-client';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type Role = components['schemas']['Role'];

export const roleKeys = {
  all: ['roles'] as const,
  detail: (id: string) => ['roles', 'detail', id] as const,
};

export function rolesQuery() {
  return queryOptions({
    queryKey: roleKeys.all,
    queryFn: () => request(api.GET('/v1/roles')),
  });
}

export function roleQuery(id: string) {
  return queryOptions({
    queryKey: roleKeys.detail(id),
    queryFn: () => request(api.GET('/v1/roles/{id}', { params: { path: { id } } })),
  });
}

export interface RoleInput {
  key: string;
  name: string;
  description?: string | null;
  permissions: string[];
}

export const rolesApi = {
  create: (body: RoleInput) => request(api.POST('/v1/roles', { body })),
  update: (id: string, body: Partial<Omit<RoleInput, 'key'>>) =>
    request(api.PATCH('/v1/roles/{id}', { params: { path: { id } }, body })),
  remove: (id: string) => request(api.DELETE('/v1/roles/{id}', { params: { path: { id } } })),
};
