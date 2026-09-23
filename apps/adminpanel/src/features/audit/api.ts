/** Typed calls of `/v1/audit` (spec §11.3). */
import { infiniteQueryOptions } from '@tanstack/react-query';

import type { components, paths } from '@mjolnir/api-client';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type AuditEntry = components['schemas']['AuditEntry'];
export type AuditActorType = AuditEntry['actorType'];

export const AUDIT_ACTOR_TYPES: readonly AuditActorType[] = [
  'user',
  'api_key',
  'impersonation',
  'system',
];

export interface AuditFilters {
  actorType?: AuditActorType | undefined;
  actorId?: string | undefined;
  action?: string | undefined;
  entityType?: string | undefined;
  entityId?: string | undefined;
  /** ISO date-times; the page builds them from the date inputs. */
  from?: string | undefined;
  to?: string | undefined;
}

export const auditKeys = {
  all: ['audit'] as const,
  list: (filters: AuditFilters) => ['audit', 'list', filters] as const,
};

type Query = NonNullable<NonNullable<paths['/v1/audit']['get']['parameters']['query']>>;

/** Drops unset filters so `exactOptionalPropertyTypes` accepts the query. */
function defined(filters: AuditFilters): Omit<Query, 'limit' | 'cursor'> {
  return Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined)) as Omit<
    Query,
    'limit' | 'cursor'
  >;
}

export function auditListQuery(filters: AuditFilters) {
  return infiniteQueryOptions({
    queryKey: auditKeys.list(filters),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      request(
        api.GET('/v1/audit', {
          params: {
            query: {
              limit: 50,
              ...defined(filters),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}
