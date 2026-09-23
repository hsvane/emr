/** Typed calls of `/v1/channels` (spec §13.2-13.3). */
import { queryOptions } from '@tanstack/react-query';

import type { components } from '@mjolnir/api-client';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type Channel = components['schemas']['Channel'];
export type WATemplate = components['schemas']['WATemplate'];

export const channelsKeys = {
  all: ['channels'] as const,
  list: () => ['channels', 'list'] as const,
  detail: (id: string) => ['channels', 'detail', id] as const,
  templates: (id: string) => ['channels', 'detail', id, 'templates'] as const,
};

export function channelsQuery() {
  return queryOptions({
    queryKey: channelsKeys.list(),
    queryFn: () => request(api.GET('/v1/channels')),
  });
}

export function channelQuery(id: string) {
  return queryOptions({
    queryKey: channelsKeys.detail(id),
    queryFn: () => request(api.GET('/v1/channels/{id}', { params: { path: { id } } })),
  });
}

export function channelTemplatesQuery(id: string) {
  return queryOptions({
    queryKey: channelsKeys.templates(id),
    queryFn: () => request(api.GET('/v1/channels/{id}/templates', { params: { path: { id } } })),
    enabled: !!id,
  });
}

export const channelsApi = {
  update: (id: string, body: { mfaSender?: boolean; name?: string }) =>
    request(api.PATCH('/v1/channels/{id}', { params: { path: { id } }, body })),
  disconnect: (id: string) =>
    request(api.DELETE('/v1/channels/{id}', { params: { path: { id } } })),
  syncTemplates: (id: string) =>
    request(api.GET('/v1/channels/{id}/templates/sync', { params: { path: { id } } })),
  listTemplates: (id: string) =>
    request(api.GET('/v1/channels/{id}/templates', { params: { path: { id } } })),
};
