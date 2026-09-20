/** Typed calls of `/v1/api-keys` (spec §9.5). */
import { queryOptions } from '@tanstack/react-query';

import type { components } from '@mjolnir/api-client';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type ApiKey = components['schemas']['ApiKey'];
export type CreatedApiKey = components['schemas']['CreatedApiKey'];

export const apiKeyKeys = {
  all: ['api-keys'] as const,
};

export function apiKeysQuery() {
  return queryOptions({
    queryKey: apiKeyKeys.all,
    queryFn: () => request(api.GET('/v1/api-keys')),
  });
}

export const apiKeysApi = {
  create: (body: { name: string; scopes: string[]; expiresAt?: string | null }) =>
    request(api.POST('/v1/api-keys', { body })),
  revoke: (id: string) => request(api.DELETE('/v1/api-keys/{id}', { params: { path: { id } } })),
};
