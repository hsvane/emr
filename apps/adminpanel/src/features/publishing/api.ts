/** Typed calls of `/v1/posts` (spec §13.7, §13.8). */
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';

import type { components } from '@mjolnir/api-client';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type Post = components['schemas']['Post'];
export type PostTarget = components['schemas']['PostTarget'];
export type PostStatus = Post['status'];
export type PostTargetStatus = PostTarget['status'];
export type PostValidation = components['schemas']['PostValidation'];
export type PostIssue = components['schemas']['PostIssue'];

export interface PostDraft {
  body?: string | null;
  media?: string[];
  targets?: string[];
  scheduledAt?: string | null;
}

export interface PostFilters {
  status?: PostStatus | undefined;
  channel?: string | undefined;
  /** ISO instants; both bounds are inclusive on the API side. */
  from?: string | undefined;
  to?: string | undefined;
}

export const POST_STATUSES: readonly PostStatus[] = [
  'draft',
  'scheduled',
  'publishing',
  'published',
  'partially_failed',
  'failed',
];

/** Mirrors `CreatePostBody` (`maxLength` / `maxItems`); the API is the authority. */
export const POST_BODY_MAX = 5000;
export const POST_MEDIA_MAX = 10;

export const postKeys = {
  all: ['posts'] as const,
  list: (filters: PostFilters) => ['posts', 'list', filters] as const,
  detail: (id: string) => ['posts', 'detail', id] as const,
};

export function postsQuery(filters: PostFilters, limit = 100) {
  return infiniteQueryOptions({
    queryKey: postKeys.list(filters),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      request(
        api.GET('/v1/posts', {
          params: {
            query: {
              limit,
              ...(filters.status ? { status: filters.status } : {}),
              ...(filters.channel ? { channel: filters.channel } : {}),
              ...(filters.from ? { from: filters.from } : {}),
              ...(filters.to ? { to: filters.to } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function postQuery(id: string) {
  return queryOptions({
    queryKey: postKeys.detail(id),
    queryFn: () => request(api.GET('/v1/posts/{id}', { params: { path: { id } } })),
    enabled: !!id,
  });
}

function stripNulls(draft: PostDraft) {
  return {
    ...(draft.body ? { body: draft.body } : {}),
    ...(draft.media ? { media: draft.media } : {}),
    ...(draft.targets ? { targets: draft.targets } : {}),
    ...(draft.scheduledAt ? { scheduledAt: draft.scheduledAt } : {}),
  };
}

export const postsApi = {
  create: (draft: PostDraft) => request(api.POST('/v1/posts', { body: stripNulls(draft) })),
  update: (id: string, draft: PostDraft) =>
    request(api.PATCH('/v1/posts/{id}', { params: { path: { id } }, body: draft })),
  remove: (id: string) => request(api.DELETE('/v1/posts/{id}', { params: { path: { id } } })),
  validate: (id: string) =>
    request(api.POST('/v1/posts/{id}/validate', { params: { path: { id } } })),
  publish: (id: string) =>
    request(api.POST('/v1/posts/{id}/publish', { params: { path: { id } } })),
  schedule: (id: string, scheduledAt: string) =>
    request(
      api.POST('/v1/posts/{id}/schedule', { params: { path: { id } }, body: { scheduledAt } }),
    ),
  cancel: (id: string) => request(api.POST('/v1/posts/{id}/cancel', { params: { path: { id } } })),
  retry: (id: string) => request(api.POST('/v1/posts/{id}/retry', { params: { path: { id } } })),
};

/** Same rule as the API's `extractLink`: the first `http(s)://` URL in the text. */
export function extractLink(body: string | undefined): string | undefined {
  const match = body?.match(/https?:\/\/[^\s<>"')\]]+/i);
  return match ? match[0] : undefined;
}
