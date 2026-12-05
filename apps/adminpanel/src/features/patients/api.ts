/** Typed calls of the Patients list and registration (plan/15). */
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';

import type { components } from '@mjolnir/api-client';
import type { CreatePatientBody, SavedListBody } from '@mjolnir/schemas';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type PatientSummary = components['schemas']['PatientSummary'];
export type { SavedList, SavedListBody, CreatePatientBody } from '@mjolnir/schemas';

/** The filter keys sent to `GET /v1/patients` and, identically, to the WhatsApp page. */
export const FILTER_KEYS = [
  'list',
  'q',
  'organizationId',
  'specialty',
  'ageGroup',
  'roundId',
] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type PatientFilters = Partial<Record<FilterKey, string>>;

/** Built-in smart lists, in the wireframe's order. */
export const BUILTIN_LISTS = [
  'active',
  'minors_ready',
  'on_hold',
  'next_step_overdue',
  'orthodontics',
  'speech_therapy',
  'out_of_town',
  'needs_support',
] as const;

export const AGE_GROUP_CODES = ['newborn', 'infant', 'child', 'adolescent', 'adult'] as const;

export const patientKeys = {
  all: ['patients'] as const,
  list: (filters: PatientFilters) => ['patients', 'list', filters] as const,
  saved: ['patients', 'saved-lists'] as const,
  rounds: (organizationId?: string) => ['patients', 'rounds', organizationId ?? null] as const,
};

export function patientsQuery(filters: PatientFilters) {
  return infiniteQueryOptions({
    queryKey: patientKeys.list(filters),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      request(
        api.GET('/v1/patients', {
          params: {
            query: {
              limit: 50,
              ...(filters.list ? { list: filters.list } : {}),
              ...(filters.q ? { q: filters.q } : {}),
              ...(filters.organizationId ? { organizationId: filters.organizationId } : {}),
              ...(filters.specialty ? { specialty: filters.specialty } : {}),
              ...(filters.ageGroup
                ? { ageGroup: filters.ageGroup as (typeof AGE_GROUP_CODES)[number] }
                : {}),
              ...(filters.roundId ? { roundId: filters.roundId } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function savedListsQuery() {
  return queryOptions({
    queryKey: patientKeys.saved,
    queryFn: () => request(api.GET('/v1/saved-lists')),
  });
}

export function roundsQuery(organizationId?: string) {
  return queryOptions({
    queryKey: patientKeys.rounds(organizationId),
    queryFn: () =>
      request(
        api.GET('/v1/rounds', { params: { query: organizationId ? { organizationId } : {} } }),
      ),
    staleTime: 60_000,
  });
}

export const patientsApi = {
  create: (body: CreatePatientBody) => request(api.POST('/v1/patients', { body })),
  remove: (id: string) => request(api.DELETE('/v1/patients/{id}', { params: { path: { id } } })),
  saveList: (body: SavedListBody) => request(api.POST('/v1/saved-lists', { body })),
  deleteList: (id: string) =>
    request(api.DELETE('/v1/saved-lists/{id}', { params: { path: { id } } })),
};
