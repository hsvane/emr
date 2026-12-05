/** Typed calls of the rounds module (`/v1/rounds…`, screening, documents; plan/16). */
import type { Static } from '@sinclair/typebox';
import { queryOptions } from '@tanstack/react-query';

import type {
  AdvanceBody,
  CreateRoundBody,
  PatientSummary,
  RoundCandidate as RoundCandidateSchema,
  RoundDocumentBody,
  StationsBody,
  UpdateRoundBody,
  Round,
  RoundDocument,
  RoundStation,
  ScreeningBoard,
  ScreeningCard,
} from '@mjolnir/schemas';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type { Round, RoundDocument, RoundStation, ScreeningBoard, ScreeningCard, PatientSummary };
export type RoundCandidate = Static<typeof RoundCandidateSchema>;

export const roundKeys = {
  all: ['rounds'] as const,
  list: (organizationId?: string) => ['rounds', 'list', organizationId ?? null] as const,
  detail: (id: string) => ['rounds', 'detail', id] as const,
  candidates: (id: string) => ['rounds', 'candidates', id] as const,
  screening: (id: string) => ['rounds', 'screening', id] as const,
  documents: (id: string) => ['rounds', 'documents', id] as const,
  patientSearch: (q: string) => ['rounds', 'patient-search', q] as const,
};

export function roundsQuery(organizationId?: string) {
  return queryOptions({
    queryKey: roundKeys.list(organizationId),
    queryFn: () =>
      request(
        api.GET('/v1/rounds', { params: { query: organizationId ? { organizationId } : {} } }),
      ),
  });
}

export function roundQuery(id: string) {
  return queryOptions({
    queryKey: roundKeys.detail(id),
    queryFn: () => request(api.GET('/v1/rounds/{id}', { params: { path: { id } } })),
  });
}

export function candidatesQuery(id: string) {
  return queryOptions({
    queryKey: roundKeys.candidates(id),
    queryFn: () => request(api.GET('/v1/rounds/{id}/candidates', { params: { path: { id } } })),
  });
}

export function screeningQuery(id: string) {
  return queryOptions({
    queryKey: roundKeys.screening(id),
    queryFn: () => request(api.GET('/v1/rounds/{id}/screening', { params: { path: { id } } })),
    // Many devices write at once during screening: never show a cached board.
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchInterval: 15_000,
  });
}

export function documentsQuery(id: string) {
  return queryOptions({
    queryKey: roundKeys.documents(id),
    queryFn: () => request(api.GET('/v1/rounds/{id}/documents', { params: { path: { id } } })),
  });
}

export function patientSearchQuery(q: string) {
  return queryOptions({
    queryKey: roundKeys.patientSearch(q),
    queryFn: () => request(api.GET('/v1/patients', { params: { query: { q, limit: 10 } } })),
    enabled: q.trim().length >= 2,
  });
}

export const roundsApi = {
  create: (body: CreateRoundBody) => request(api.POST('/v1/rounds', { body })),
  update: (id: string, body: UpdateRoundBody) =>
    request(api.PATCH('/v1/rounds/{id}', { params: { path: { id } }, body })),
  putDurations: (id: string, durations: Record<string, number>) =>
    request(
      api.PUT('/v1/rounds/{id}/durations', { params: { path: { id } }, body: { durations } }),
    ),
  putStations: (id: string, stations: StationsBody['stations']) =>
    request(api.PUT('/v1/rounds/{id}/stations', { params: { path: { id } }, body: { stations } })),
  resetStations: (id: string) =>
    request(api.POST('/v1/rounds/{id}/stations/reset', { params: { path: { id } } })),
  addCandidates: (id: string, patientIds: string[]) =>
    request(
      api.POST('/v1/rounds/{id}/candidates', { params: { path: { id } }, body: { patientIds } }),
    ),
  removeCandidate: (id: string, patientId: string) =>
    request(
      api.DELETE('/v1/rounds/{id}/candidates/{patientId}', { params: { path: { id, patientId } } }),
    ),
  arrive: (id: string, patientId: string) =>
    request(
      api.POST('/v1/rounds/{id}/screening/arrive', {
        params: { path: { id } },
        body: { patientId },
      }),
    ),
  advance: (visitId: string, body: AdvanceBody) =>
    request(
      api.POST('/v1/screening-visits/{id}/advance', { params: { path: { id: visitId } }, body }),
    ),
  addDocument: (id: string, body: RoundDocumentBody) =>
    request(api.POST('/v1/rounds/{id}/documents', { params: { path: { id } }, body })),
  removeDocument: (documentId: string) =>
    request(api.DELETE('/v1/round-documents/{id}', { params: { path: { id: documentId } } })),
};
