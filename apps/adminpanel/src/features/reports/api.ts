/** Program report query and the contacts export task (plan/19). */
import { queryOptions } from '@tanstack/react-query';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export interface ReportFilters {
  organizationId?: string | undefined;
  roundId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

export function programReportQuery(filters: ReportFilters) {
  return queryOptions({
    queryKey: ['reports', 'program', filters] as const,
    queryFn: () =>
      request(
        api.GET('/v1/reports/program', {
          params: {
            query: {
              ...(filters.organizationId ? { organizationId: filters.organizationId } : {}),
              ...(filters.roundId ? { roundId: filters.roundId } : {}),
              ...(filters.from ? { from: filters.from } : {}),
              ...(filters.to ? { to: filters.to } : {}),
            },
          },
        }),
      ),
  });
}

export function ageReportQuery(filters: ReportFilters) {
  return queryOptions({
    queryKey: ['reports', 'ages', filters] as const,
    queryFn: () =>
      request(
        api.GET('/v1/reports/ages', {
          params: {
            query: {
              ...(filters.organizationId ? { organizationId: filters.organizationId } : {}),
              ...(filters.roundId ? { roundId: filters.roundId } : {}),
              ...(filters.from ? { from: filters.from } : {}),
              ...(filters.to ? { to: filters.to } : {}),
            },
          },
        }),
      ),
  });
}

export function roundsListQuery(organizationId?: string) {
  return queryOptions({
    queryKey: ['reports', 'rounds', organizationId ?? null] as const,
    queryFn: () =>
      request(
        api.GET('/v1/rounds', { params: { query: organizationId ? { organizationId } : {} } }),
      ),
    staleTime: 60_000,
  });
}

export const reportsApi = {
  exportContacts: (params: Record<string, unknown>) =>
    request(
      api.POST('/v1/tasks', {
        body: { taskKey: 'patients.contacts_export', params },
      }),
    ),
  task: (id: string) => request(api.GET('/v1/tasks/{id}', { params: { path: { id } } })),
  taskResult: (id: string) =>
    request(api.GET('/v1/tasks/{id}/result', { params: { path: { id } } })),
};
