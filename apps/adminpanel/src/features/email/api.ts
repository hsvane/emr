/** Typed calls of `/v1/email/*` (spec §11.6). */
import { infiniteQueryOptions } from '@tanstack/react-query';

import type { components } from '@mjolnir/api-client';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type EmailLogEntry = components['schemas']['EmailLogEntry'];
export type EmailStatus = EmailLogEntry['status'];
export type TestEmailResult = components['schemas']['TestEmailResult'];

export const EMAIL_STATUSES: readonly EmailStatus[] = ['queued', 'sent', 'failed'];

export interface EmailLogFilters {
  q?: string | undefined;
  status?: EmailStatus | undefined;
  template?: string | undefined;
}

export const emailKeys = {
  all: ['email'] as const,
  log: (filters: EmailLogFilters) => ['email', 'log', filters] as const,
};

export function emailLogQuery(filters: EmailLogFilters) {
  return infiniteQueryOptions({
    queryKey: emailKeys.log(filters),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      request(
        api.GET('/v1/email/log', {
          params: {
            query: {
              limit: 50,
              ...(filters.q ? { q: filters.q } : {}),
              ...(filters.status ? { status: filters.status } : {}),
              ...(filters.template ? { template: filters.template } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export const emailApi = {
  sendTest: (to: string) => request(api.POST('/v1/email/test', { body: { to } })),
};
