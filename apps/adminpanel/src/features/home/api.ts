/** Typed call of `GET /v1/dashboard` (spec §16.1). */
import { queryOptions } from '@tanstack/react-query';

import type { components } from '@mjolnir/api-client';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type Dashboard = components['schemas']['Dashboard'];

export const dashboardKeys = {
  all: ['dashboard'] as const,
};

export function dashboardQuery() {
  return queryOptions({
    queryKey: dashboardKeys.all,
    queryFn: () => request(api.GET('/v1/dashboard')),
    staleTime: 30_000,
  });
}
