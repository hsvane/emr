/** Typed calls of the Screening section (QR cards, station coverage; plan/16). */
import { queryOptions } from '@tanstack/react-query';

import type { ScreeningEntry } from '@mjolnir/schemas';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type { ScreeningEntry };

export const screeningKeys = {
  entry: (roundId: string, patientId: string) =>
    ['screening', 'entry', roundId, patientId] as const,
};

export function entryQuery(roundId: string, patientId: string) {
  return queryOptions({
    queryKey: screeningKeys.entry(roundId, patientId),
    queryFn: () =>
      request(
        api.GET('/v1/rounds/{id}/screening/patients/{patientId}', {
          params: { path: { id: roundId, patientId } },
        }),
      ),
    // Every scan reads the patient fresh: other stations may have just saved data.
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  });
}

export const screeningApi = {
  byCard: (roundId: string, code: string) =>
    request(
      api.GET('/v1/rounds/{id}/screening/cards/{code}', {
        params: { path: { id: roundId, code } },
      }),
    ),
  arrive: (roundId: string, patientId: string, cardCode?: string) =>
    request(
      api.POST('/v1/rounds/{id}/screening/arrive', {
        params: { path: { id: roundId } },
        body: { patientId, ...(cardCode ? { cardCode } : {}) },
      }),
    ),
  cover: (visitId: string, stationCode: string) =>
    request(
      api.POST('/v1/screening-visits/{id}/cover', {
        params: { path: { id: visitId } },
        body: { stationCode },
      }),
    ),
  setCard: (visitId: string, cardCode: string | null) =>
    request(
      api.PUT('/v1/screening-visits/{id}/card', {
        params: { path: { id: visitId } },
        body: { cardCode },
      }),
    ),
  setStationState: (visitId: string, stationCode: string, covered: boolean) =>
    request(
      api.PUT('/v1/screening-visits/{id}/station-state', {
        params: { path: { id: visitId } },
        body: { stationCode, covered },
      }),
    ),
  move: (visitId: string, toStation: string) =>
    request(
      api.POST('/v1/screening-visits/{id}/advance', {
        params: { path: { id: visitId } },
        body: { toStation },
      }),
    ),
  approve: (visitId: string) =>
    request(
      api.POST('/v1/screening-visits/{id}/advance', {
        params: { path: { id: visitId } },
        body: { result: 'approved' },
      }),
    ),
};
