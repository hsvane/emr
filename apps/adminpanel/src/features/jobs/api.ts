/** Typed calls of the jobs module (spec §12.5–§12.8): crons, routines, tasks and the queues. */
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';

import type { components } from '@mjolnir/api-client';
import type {
  CreateScheduledTaskBody,
  CronOverrideBody,
  RunTaskBody,
  UpdateScheduledTaskBody,
} from '@mjolnir/schemas';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type CronSummary = components['schemas']['CronSummary'];
export type CronRun = components['schemas']['CronRun'];
export type CronPreview = components['schemas']['CronPreview'];
export type ScheduledTask = components['schemas']['ScheduledTask'];
export type Task = components['schemas']['Task'];
export type TaskStatus = Task['status'];
export type TaskType = components['schemas']['TaskType'];
export type JobsOverview = components['schemas']['JobsOverview'];

export const TASK_STATUSES: readonly TaskStatus[] = [
  'queued',
  'running',
  'succeeded',
  'failed',
  'cancelled',
];

export interface TaskFilters {
  status?: TaskStatus | undefined;
  taskKey?: string | undefined;
}

export const jobsKeys = {
  all: ['jobs'] as const,
  crons: ['jobs', 'crons'] as const,
  cronRuns: (key: string) => ['jobs', 'crons', key, 'runs'] as const,
  routines: ['jobs', 'routines'] as const,
  taskTypes: ['jobs', 'task-types'] as const,
  tasks: (filters: TaskFilters) => ['jobs', 'tasks', filters] as const,
  task: (id: string) => ['jobs', 'task', id] as const,
  overview: ['jobs', 'overview'] as const,
};

export function cronsQuery() {
  return queryOptions({
    queryKey: jobsKeys.crons,
    queryFn: () => request(api.GET('/v1/crons')),
  });
}

export function cronRunsQuery(key: string) {
  return infiniteQueryOptions({
    queryKey: jobsKeys.cronRuns(key),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      request(
        api.GET('/v1/crons/{key}/runs', {
          params: {
            path: { key },
            query: { limit: 25, ...(pageParam ? { cursor: pageParam } : {}) },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function routinesQuery() {
  return queryOptions({
    queryKey: jobsKeys.routines,
    queryFn: () => request(api.GET('/v1/scheduled-tasks')),
  });
}

export function taskTypesQuery() {
  return queryOptions({
    queryKey: jobsKeys.taskTypes,
    queryFn: () => request(api.GET('/v1/task-types')),
    staleTime: 5 * 60_000,
  });
}

export function tasksQuery(filters: TaskFilters) {
  return infiniteQueryOptions({
    queryKey: jobsKeys.tasks(filters),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      request(
        api.GET('/v1/tasks', {
          params: {
            query: {
              limit: 50,
              ...(filters.status ? { status: filters.status } : {}),
              ...(filters.taskKey ? { taskKey: filters.taskKey } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function taskQuery(id: string) {
  return queryOptions({
    queryKey: jobsKeys.task(id),
    queryFn: () => request(api.GET('/v1/tasks/{id}', { params: { path: { id } } })),
  });
}

export function overviewQuery() {
  return queryOptions({
    queryKey: jobsKeys.overview,
    queryFn: () => request(api.GET('/v1/jobs')),
  });
}

export const jobsApi = {
  previewCron: (schedule: string, timezone?: string) =>
    request(
      api.POST('/v1/crons/preview', {
        body: { schedule, ...(timezone ? { timezone } : {}) },
      }),
    ),
  setCronOverride: (key: string, body: CronOverrideBody) =>
    request(api.PUT('/v1/crons/{key}', { params: { path: { key } }, body })),
  clearCronOverride: (key: string) =>
    request(api.DELETE('/v1/crons/{key}', { params: { path: { key } } })),
  runCron: (key: string) => request(api.POST('/v1/crons/{key}/run', { params: { path: { key } } })),
  createRoutine: (body: CreateScheduledTaskBody) =>
    request(api.POST('/v1/scheduled-tasks', { body })),
  updateRoutine: (id: string, body: UpdateScheduledTaskBody) =>
    request(api.PATCH('/v1/scheduled-tasks/{id}', { params: { path: { id } }, body })),
  deleteRoutine: (id: string) =>
    request(api.DELETE('/v1/scheduled-tasks/{id}', { params: { path: { id } } })),
  runRoutine: (id: string) =>
    request(api.POST('/v1/scheduled-tasks/{id}/run', { params: { path: { id } } })),
  runTask: (body: RunTaskBody) => request(api.POST('/v1/tasks', { body })),
  cancelTask: (id: string) =>
    request(api.POST('/v1/tasks/{id}/cancel', { params: { path: { id } } })),
  taskResult: (id: string) =>
    request(api.GET('/v1/tasks/{id}/result', { params: { path: { id } } })),
};
