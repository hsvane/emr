/** Typed calls of the patient chart (plan/15, plan/17): chart DTO, clinical records, protocol. */
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';

import type {
  CandidacyBody,
  ClinicalNote,
  ClinicalNoteBody,
  ConsentBody,
  NextStepBody,
  ObservationBody,
  PatientMediaBody,
  PrescriptionBody,
  StudyBody,
  UpdateNextStepBody,
} from '@mjolnir/schemas';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type { ClinicalNote };

export const chartKeys = {
  all: (id: string) => ['chart', id] as const,
  chart: (id: string) => ['chart', id, 'chart'] as const,
  protocol: (id: string) => ['chart', id, 'protocol'] as const,
  timeline: (id: string, kinds: string) => ['chart', id, 'timeline', kinds] as const,
  notes: (id: string, translate: string) => ['chart', id, 'notes', translate] as const,
  observations: (id: string) => ['chart', id, 'observations'] as const,
  prescriptions: (id: string) => ['chart', id, 'prescriptions'] as const,
  studies: (id: string) => ['chart', id, 'studies'] as const,
  media: (id: string) => ['chart', id, 'media'] as const,
  consents: (id: string) => ['chart', id, 'consents'] as const,
  candidacy: (id: string) => ['chart', id, 'candidacy'] as const,
};

export function chartQuery(id: string) {
  return queryOptions({
    queryKey: chartKeys.chart(id),
    queryFn: () => request(api.GET('/v1/patients/{id}', { params: { path: { id } } })),
  });
}

export function protocolQuery(id: string) {
  return queryOptions({
    queryKey: chartKeys.protocol(id),
    queryFn: () => request(api.GET('/v1/patients/{id}/protocol', { params: { path: { id } } })),
  });
}

export function timelineQuery(id: string, kinds: string) {
  return queryOptions({
    queryKey: chartKeys.timeline(id, kinds),
    queryFn: () =>
      request(
        api.GET('/v1/patients/{id}/timeline', {
          params: { path: { id }, query: kinds ? { kinds } : {} },
        }),
      ),
  });
}

/** Notes; `translate` is the viewer's locale when content translation is on (spec §15.4). */
export function notesQuery(id: string, translate: string) {
  return queryOptions({
    queryKey: chartKeys.notes(id, translate),
    queryFn: () =>
      request(
        api.GET('/v1/patients/{id}/notes', {
          params: { path: { id }, query: translate ? { translate } : {} },
        }),
      ),
  });
}

export function observationsQuery(id: string) {
  return queryOptions({
    queryKey: chartKeys.observations(id),
    queryFn: () => request(api.GET('/v1/patients/{id}/observations', { params: { path: { id } } })),
  });
}

export function prescriptionsQuery(id: string) {
  return queryOptions({
    queryKey: chartKeys.prescriptions(id),
    queryFn: () =>
      request(api.GET('/v1/patients/{id}/prescriptions', { params: { path: { id } } })),
  });
}

export function studiesQuery(id: string) {
  return queryOptions({
    queryKey: chartKeys.studies(id),
    queryFn: () => request(api.GET('/v1/patients/{id}/studies', { params: { path: { id } } })),
  });
}

export function mediaQuery(id: string) {
  return queryOptions({
    queryKey: chartKeys.media(id),
    queryFn: () => request(api.GET('/v1/patients/{id}/media', { params: { path: { id } } })),
  });
}

export function consentsQuery(id: string) {
  return queryOptions({
    queryKey: chartKeys.consents(id),
    queryFn: () => request(api.GET('/v1/patients/{id}/consents', { params: { path: { id } } })),
  });
}

export function candidacyHistoryQuery(id: string) {
  return queryOptions({
    queryKey: chartKeys.candidacy(id),
    queryFn: () => request(api.GET('/v1/patients/{id}/candidacy', { params: { path: { id } } })),
  });
}

/** A mutation that refreshes everything under the patient's chart keys on success. */
function useChartMutation<TVars>(id: string, fn: (vars: TVars) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chartKeys.all(id) }),
  });
}

export function useAddNote(id: string) {
  return useChartMutation(id, (body: ClinicalNoteBody) =>
    request(api.POST('/v1/patients/{id}/notes', { params: { path: { id } }, body })),
  );
}

export function useAddObservation(id: string) {
  return useChartMutation(id, (body: ObservationBody) =>
    request(api.POST('/v1/patients/{id}/observations', { params: { path: { id } }, body })),
  );
}

export function useAddPrescription(id: string) {
  return useChartMutation(id, (body: PrescriptionBody) =>
    request(api.POST('/v1/patients/{id}/prescriptions', { params: { path: { id } }, body })),
  );
}

export function useEndPrescription(id: string) {
  return useChartMutation(id, (rx: string) =>
    request(
      api.PATCH('/v1/prescriptions/{id}', {
        params: { path: { id: rx } },
        body: { status: 'ended' },
      }),
    ),
  );
}

export function useAddStudy(id: string) {
  return useChartMutation(id, (body: StudyBody) =>
    request(api.POST('/v1/patients/{id}/studies', { params: { path: { id } }, body })),
  );
}

export function useDeleteStudy(id: string) {
  return useChartMutation(id, (study: string) =>
    request(api.DELETE('/v1/studies/{id}', { params: { path: { id: study } } })),
  );
}

export function useAddMedia(id: string) {
  return useChartMutation(id, (body: PatientMediaBody) =>
    request(api.POST('/v1/patients/{id}/media', { params: { path: { id } }, body })),
  );
}

export function useDeleteMedia(id: string) {
  return useChartMutation(id, (media: string) =>
    request(api.DELETE('/v1/media/{id}', { params: { path: { id: media } } })),
  );
}

export function useAddConsent(id: string) {
  return useChartMutation(id, (body: ConsentBody) =>
    request(api.POST('/v1/patients/{id}/consents', { params: { path: { id } }, body })),
  );
}

export function useCreateStep(id: string) {
  return useChartMutation(id, (body: NextStepBody) =>
    request(api.POST('/v1/patients/{id}/next-steps', { params: { path: { id } }, body })),
  );
}

export function useUpdateStep(id: string) {
  return useChartMutation(id, (vars: { stepId: string; body: UpdateNextStepBody }) =>
    request(
      api.PATCH('/v1/next-steps/{id}', { params: { path: { id: vars.stepId } }, body: vars.body }),
    ),
  );
}

export function useChangeCandidacy(id: string) {
  return useChartMutation(id, (body: CandidacyBody) =>
    request(api.POST('/v1/patients/{id}/candidacy', { params: { path: { id } }, body })),
  );
}
