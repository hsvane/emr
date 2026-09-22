/** Typed calls of `/v1/translations` (spec §15.4). */
import { infiniteQueryOptions } from '@tanstack/react-query';

import type { components } from '@mjolnir/api-client';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type Translation = components['schemas']['Translation'];
export type ReviewQueueItem = components['schemas']['ReviewQueueItem'];
export type TranslationHealth = components['schemas']['TranslationHealth'];

/** A translatable field as the API returns it with `?translate=<locale>`, or the plain original. */
export interface TranslatableValue {
  text: string;
  locale: string | null;
  translations: Record<
    string,
    {
      text: string;
      status: 'machine' | 'reviewed';
      stale: boolean;
      provider: string;
      updatedAt: string;
    }
  >;
}

export interface TranslatableRef {
  entityType: string;
  entityId: string;
  field: string;
}

export type ReviewFilter = 'machine' | 'stale' | 'reviewed';

export const translationKeys = {
  all: ['translations'] as const,
  queue: (filters: { status?: ReviewFilter; targetLocale?: string }) =>
    ['translations', 'queue', filters] as const,
};

export function reviewQueueQuery(filters: { status?: ReviewFilter; targetLocale?: string }) {
  return infiniteQueryOptions({
    queryKey: translationKeys.queue(filters),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      request(
        api.GET('/v1/translations/review-queue', {
          params: {
            query: {
              limit: 25,
              ...(filters.status ? { status: filters.status } : {}),
              ...(filters.targetLocale ? { targetLocale: filters.targetLocale } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

const path = (ref: TranslatableRef) => ({
  entityType: ref.entityType,
  entityId: ref.entityId,
  field: ref.field,
});

export const translationsApi = {
  request: (ref: TranslatableRef, targetLocale: string) =>
    request(
      api.POST('/v1/translations/{entityType}/{entityId}/{field}', {
        params: { path: path(ref) },
        body: { targetLocale },
      }),
    ),
  review: (ref: TranslatableRef, targetLocale: string, text: string) =>
    request(
      api.PUT('/v1/translations/{entityType}/{entityId}/{field}', {
        params: { path: path(ref) },
        body: { targetLocale, text },
      }),
    ),
  health: () => request(api.POST('/v1/translations/health')),
};
