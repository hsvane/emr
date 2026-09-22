/**
 * Request schemas of the `ai` routes (spec §11.7). The DTOs themselves live in
 * `packages/schemas` because the panel shares them; only the list filters are the API's own.
 */
import { Type, type Static } from '@sinclair/typebox';

import {
  AiInteractionKind,
  AiInteractionStatus,
  AiRating,
  Id,
  PaginationQuery,
  Timestamp,
} from '@mjolnir/schemas';

export {
  AiFeedbackBody,
  AiInteraction,
  AiLesson,
  AiRunAccepted,
  AiRunResult,
  AiStatus,
  AiTestBody,
  AiTestResult,
  AiUsageDto,
  CreateAiLessonBody,
  RunAiBody,
  UpdateAiLessonBody,
} from '@mjolnir/schemas';

/**
 * `GET /v1/ai/interactions` filters. `requestedBy` is a filter, never an authorization: a caller
 * without `ai.manage` is pinned to its own rows by the service, whatever it asks for (§11.7).
 */
export const AiInteractionsListQuery = Type.Intersect([
  PaginationQuery,
  Type.Object({
    kind: Type.Optional(AiInteractionKind),
    status: Type.Optional(AiInteractionStatus),
    rating: Type.Optional(AiRating),
    conversationId: Type.Optional(Id),
    requestedBy: Type.Optional(Id),
    from: Type.Optional(Timestamp),
    to: Type.Optional(Timestamp),
  }),
]);
export type AiInteractionsListQuery = Static<typeof AiInteractionsListQuery>;

export const AiLessonsListQuery = Type.Intersect([
  PaginationQuery,
  Type.Object({
    enabled: Type.Optional(Type.Boolean()),
    taskKey: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
  }),
]);
export type AiLessonsListQuery = Static<typeof AiLessonsListQuery>;
