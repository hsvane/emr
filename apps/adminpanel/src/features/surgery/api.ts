/** Typed calls of planning, daily OR plan, post-op and review days (plan/16, plan/17). */
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';

import type {
  DailyPlan,
  MoveCaseBody,
  OperativeNoteBody,
  PacuNoteBody,
  PatientSummary,
  PlanningBoard,
  PostopCase,
  ReviewDay,
  ReviewDayBody,
  SurgeryCase,
  UpdateCaseBody,
  UpdateReviewDayBody,
} from '@mjolnir/schemas';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type { DailyPlan, PatientSummary, PlanningBoard, PostopCase, ReviewDay, SurgeryCase };

export const surgeryKeys = {
  round: (roundId: string) => ['surgery', roundId] as const,
  planning: (roundId: string) => ['surgery', roundId, 'planning'] as const,
  dailyPlan: (roundId: string, date: string | undefined) =>
    ['surgery', roundId, 'daily', date ?? null] as const,
  postop: (roundId: string) => ['surgery', roundId, 'postop'] as const,
  reviewDays: ['surgery', 'review-days'] as const,
  reviewDayList: (organizationId: string | undefined) =>
    ['surgery', 'review-days', organizationId ?? null] as const,
  followupPatients: (organizationId: string | undefined) =>
    ['surgery', 'followup-patients', organizationId ?? null] as const,
  patientSearch: (q: string, organizationId: string | undefined) =>
    ['surgery', 'patient-search', q, organizationId ?? null] as const,
};

export function planningQuery(roundId: string) {
  return queryOptions({
    queryKey: surgeryKeys.planning(roundId),
    queryFn: () =>
      request(api.GET('/v1/rounds/{id}/planning', { params: { path: { id: roundId } } })),
  });
}

export function dailyPlanQuery(roundId: string, date: string | undefined) {
  return queryOptions({
    queryKey: surgeryKeys.dailyPlan(roundId, date),
    queryFn: () =>
      request(
        api.GET('/v1/rounds/{id}/daily-plan', {
          params: { path: { id: roundId }, query: date ? { date } : {} },
        }),
      ),
  });
}

export function postopQuery(roundId: string) {
  return queryOptions({
    queryKey: surgeryKeys.postop(roundId),
    queryFn: () =>
      request(api.GET('/v1/rounds/{id}/postop', { params: { path: { id: roundId } } })),
  });
}

export function reviewDaysQuery(organizationId: string | undefined) {
  return queryOptions({
    queryKey: surgeryKeys.reviewDayList(organizationId),
    queryFn: () =>
      request(
        api.GET('/v1/review-days', { params: { query: organizationId ? { organizationId } : {} } }),
      ),
  });
}

/** Active patients; the page keeps those whose open next step came from a discharge. */
export function followupPatientsQuery(organizationId: string | undefined) {
  return queryOptions({
    queryKey: surgeryKeys.followupPatients(organizationId),
    queryFn: () =>
      request(
        api.GET('/v1/patients', {
          params: {
            query: { list: 'active', limit: 200, ...(organizationId ? { organizationId } : {}) },
          },
        }),
      ),
  });
}

export function patientSearchQuery(q: string, organizationId: string | undefined) {
  return queryOptions({
    queryKey: surgeryKeys.patientSearch(q, organizationId),
    queryFn: () =>
      request(
        api.GET('/v1/patients', {
          params: { query: { q, limit: 20, ...(organizationId ? { organizationId } : {}) } },
        }),
      ),
    enabled: q.trim().length >= 2,
  });
}

/** Moves or schedules a case; the response is the whole refreshed board. */
export function useMoveCase(roundId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: MoveCaseBody) =>
      request(api.PUT('/v1/rounds/{id}/planning', { params: { path: { id: roundId } }, body })),
    onSuccess: (board) => {
      client.setQueryData(surgeryKeys.planning(roundId), board);
      void client.invalidateQueries({ queryKey: surgeryKeys.round(roundId) });
    },
  });
}

export function useUpdateCase(roundId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateCaseBody }) =>
      request(api.PATCH('/v1/cases/{id}', { params: { path: { id } }, body })),
    onSuccess: () => client.invalidateQueries({ queryKey: surgeryKeys.round(roundId) }),
  });
}

export function useOperativeNote(roundId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: OperativeNoteBody }) =>
      request(api.POST('/v1/cases/{id}/operative-note', { params: { path: { id } }, body })),
    onSuccess: () => client.invalidateQueries({ queryKey: surgeryKeys.postop(roundId) }),
  });
}

export function usePacuNote(roundId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: PacuNoteBody }) =>
      request(api.POST('/v1/cases/{id}/pacu-notes', { params: { path: { id } }, body })),
    onSuccess: () => client.invalidateQueries({ queryKey: surgeryKeys.postop(roundId) }),
  });
}

export function useDischarge(roundId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      request(api.POST('/v1/cases/{id}/discharge', { params: { path: { id } } })),
    onSuccess: () => client.invalidateQueries({ queryKey: surgeryKeys.postop(roundId) }),
  });
}

export function useCreateReviewDay() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ReviewDayBody) => request(api.POST('/v1/review-days', { body })),
    onSuccess: () => client.invalidateQueries({ queryKey: surgeryKeys.reviewDays }),
  });
}

export function useUpdateReviewDay() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateReviewDayBody }) =>
      request(api.PATCH('/v1/review-days/{id}', { params: { path: { id } }, body })),
    onSuccess: () => client.invalidateQueries({ queryKey: surgeryKeys.reviewDays }),
  });
}

export function usePutReviewDayPatients() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patientIds }: { id: string; patientIds: string[] }) =>
      request(
        api.PUT('/v1/review-days/{id}/patients', {
          params: { path: { id } },
          body: { patientIds },
        }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: surgeryKeys.reviewDays }),
  });
}

/** Every surgery day (`YYYY-MM-DD`) from `start` to `end`, inclusive (mirrors the API). */
export function daysBetween(start: string, end: string): string[] {
  const days: string[] = [];
  const cursor = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  while (cursor <= last && days.length < 60) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}
