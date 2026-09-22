/** Typed calls of the AI module (spec §11.7): status, runs, tests, interactions and lessons. */
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';

import type { components } from '@mjolnir/api-client';
import type {
  AiCapability,
  AiFeedbackBody,
  CreateAiLessonBody,
  RunAiBody,
  UpdateAiLessonBody,
} from '@mjolnir/schemas';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type AiStatus = components['schemas']['AiStatus'];
export type AiInteraction = components['schemas']['AiInteraction'];
export type AiInteractionKind = AiInteraction['kind'];
export type AiInteractionStatus = AiInteraction['status'];
export type AiRating = NonNullable<AiInteraction['rating']>;
export type AiLesson = components['schemas']['AiLesson'];
export type AiRunResult = components['schemas']['AiRunResult'];
export type AiRunAccepted = components['schemas']['AiRunAccepted'];
export type AiTestResult = components['schemas']['AiTestResult'];
/**
 * The agent's answer travels inside `AiRunResult.result`, which the contract types as `unknown`
 * (every capability returns its own shape), so its type comes from the shared schemas package.
 */
export type {
  AiAgentResult,
  AiChatMessage,
  AiExecutedToolCall,
  AiPendingToolCall,
} from '@mjolnir/schemas';

export const AI_INTERACTION_KINDS: readonly AiInteractionKind[] = [
  'chat',
  'vision',
  'stt',
  'tts',
  'agent',
  'test',
];

export const AI_INTERACTION_STATUSES: readonly AiInteractionStatus[] = [
  'succeeded',
  'failed',
  'timeout',
  'cancelled',
];

export interface InteractionFilters {
  kind?: AiInteractionKind | undefined;
  status?: AiInteractionStatus | undefined;
  rating?: AiRating | undefined;
}

export interface LessonFilters {
  enabled?: boolean | undefined;
  taskKey?: string | undefined;
}

export const aiKeys = {
  all: ['ai'] as const,
  status: ['ai', 'status'] as const,
  interactions: (filters: InteractionFilters) => ['ai', 'interactions', filters] as const,
  interaction: (id: string) => ['ai', 'interaction', id] as const,
  lessons: (filters: LessonFilters) => ['ai', 'lessons', filters] as const,
};

export function aiStatusQuery() {
  return queryOptions({
    queryKey: aiKeys.status,
    queryFn: () => request(api.GET('/v1/ai/status')),
  });
}

export function interactionsQuery(filters: InteractionFilters) {
  return infiniteQueryOptions({
    queryKey: aiKeys.interactions(filters),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      request(
        api.GET('/v1/ai/interactions', {
          params: {
            query: {
              limit: 25,
              ...(filters.kind ? { kind: filters.kind } : {}),
              ...(filters.status ? { status: filters.status } : {}),
              ...(filters.rating ? { rating: filters.rating } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function interactionQuery(id: string) {
  return queryOptions({
    queryKey: aiKeys.interaction(id),
    queryFn: () => request(api.GET('/v1/ai/interactions/{id}', { params: { path: { id } } })),
  });
}

export function lessonsQuery(filters: LessonFilters) {
  return infiniteQueryOptions({
    queryKey: aiKeys.lessons(filters),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      request(
        api.GET('/v1/ai/lessons', {
          params: {
            query: {
              limit: 25,
              ...(filters.enabled !== undefined ? { enabled: filters.enabled } : {}),
              ...(filters.taskKey ? { taskKey: filters.taskKey } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** `202` carries a task id and nothing else; that is how the panel tells the two modes apart. */
export function isAccepted(outcome: AiRunResult | AiRunAccepted): outcome is AiRunAccepted {
  return 'taskId' in outcome;
}

export const aiApi = {
  run: (body: RunAiBody) => request(api.POST('/v1/ai/run', { body })),
  test: (capability: AiCapability) => request(api.POST('/v1/ai/test', { body: { capability } })),
  feedback: (id: string, body: AiFeedbackBody) =>
    request(api.POST('/v1/ai/interactions/{id}/feedback', { params: { path: { id } }, body })),
  createLesson: (body: CreateAiLessonBody) => request(api.POST('/v1/ai/lessons', { body })),
  updateLesson: (id: string, body: UpdateAiLessonBody) =>
    request(api.PUT('/v1/ai/lessons/{id}', { params: { path: { id } }, body })),
  deleteLesson: (id: string) =>
    request(api.DELETE('/v1/ai/lessons/{id}', { params: { path: { id } } })),
};
