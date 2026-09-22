/**
 * DTOs of the AI module (spec §11.7). Shared with the panel's *AI* section: status, runs,
 * interactions, feedback and lessons. Provider credentials never appear here; `AiStatus` reports
 * only whether each capability is configured, and base URLs already masked by the service.
 */
import { type Static, type TLiteral, type TUnion, Type } from '@sinclair/typebox';

import { Id, NullableId, NullableString, NullableTimestamp, Timestamp } from './common.js';

const Enum = <const T extends readonly string[]>(values: T) =>
  Type.Union(values.map((value) => Type.Literal(value))) as TUnion<TLiteral<T[number]>[]>;

/** The five task types of §11.7, in the order the panel's *Playground* shows them. */
export const AI_TASK_KEYS = [
  'ai.analyze_image',
  'ai.transcribe',
  'ai.synthesize',
  'ai.agent_chat',
  'ai.learning.export',
] as const;
export const AiTaskKey = Enum(AI_TASK_KEYS);
export type AiTaskKey = Static<typeof AiTaskKey>;

/**
 * Provider capabilities. `vision`, `stt`, `tts` and `agent` are the members of `ai.features`;
 * `chat` is not opt-in per tenant (§11.7) — it is gated by `ai.enabled` and driver support alone,
 * so Stage 11's `llm` translation driver works without turning the agent on.
 */
export const AI_CAPABILITIES = ['chat', 'vision', 'stt', 'tts', 'agent'] as const;
export const AiCapability = Enum(AI_CAPABILITIES);
export type AiCapability = Static<typeof AiCapability>;

export const AI_INTERACTION_KINDS = ['chat', 'vision', 'stt', 'tts', 'agent', 'test'] as const;
export const AiInteractionKind = Enum(AI_INTERACTION_KINDS);
export type AiInteractionKind = Static<typeof AiInteractionKind>;

export const AI_INTERACTION_STATUSES = ['succeeded', 'failed', 'timeout', 'cancelled'] as const;
export const AiInteractionStatus = Enum(AI_INTERACTION_STATUSES);
export type AiInteractionStatus = Static<typeof AiInteractionStatus>;

export const AI_RATINGS = ['up', 'down'] as const;
export const AiRating = Enum(AI_RATINGS);
export type AiRating = Static<typeof AiRating>;

export const AI_LESSON_TRIGGERS = ['failure', 'feedback', 'manual'] as const;
export const AiLessonTrigger = Enum(AI_LESSON_TRIGGERS);
export type AiLessonTrigger = Static<typeof AiLessonTrigger>;

export const AiUsageDto = Type.Object(
  {
    inputTokens: Type.Integer(),
    outputTokens: Type.Integer(),
    durationMs: Type.Integer(),
  },
  { $id: 'AiUsage' },
);
export type AiUsageDto = Static<typeof AiUsageDto>;

/** One row of `ai_interactions`; `request`/`response` follow `ai.store_payloads` (§11.7). */
export const AiInteraction = Type.Object(
  {
    id: Id,
    kind: AiInteractionKind,
    taskKey: NullableString,
    taskId: NullableId,
    conversationId: NullableId,
    provider: Type.String(),
    model: Type.String(),
    request: Type.Unknown(),
    response: Type.Unknown(),
    inputTokens: Type.Integer(),
    outputTokens: Type.Integer(),
    durationMs: Type.Integer(),
    status: AiInteractionStatus,
    errorCode: NullableString,
    error: NullableString,
    rating: Type.Union([AiRating, Type.Null()]),
    correction: NullableString,
    comment: NullableString,
    feedbackBy: NullableId,
    feedbackAt: NullableTimestamp,
    requestedBy: NullableId,
    createdAt: Timestamp,
  },
  { $id: 'AiInteraction' },
);
export type AiInteraction = Static<typeof AiInteraction>;

export const AiLesson = Type.Object(
  {
    id: Id,
    /** Null applies the lesson to every task key. */
    taskKey: NullableString,
    trigger: AiLessonTrigger,
    summary: Type.String(),
    instruction: Type.String(),
    sourceInteractionId: NullableId,
    enabled: Type.Boolean(),
    createdBy: NullableId,
    createdAt: Timestamp,
    updatedAt: Timestamp,
  },
  { $id: 'AiLesson' },
);
export type AiLesson = Static<typeof AiLesson>;

/** Effective configuration of one capability (§11.7 `GET /v1/ai/status`). */
export const AiCapabilityStatus = Type.Object({
  capability: AiCapability,
  /** Listed in `ai.features`; `chat` is always enabled when AI is (§11.7). */
  enabled: Type.Boolean(),
  /** The effective driver implements it. */
  supported: Type.Boolean(),
  /** Base URL and credentials resolve to something usable. */
  configured: Type.Boolean(),
  model: NullableString,
});
export type AiCapabilityStatus = Static<typeof AiCapabilityStatus>;

export const AiStatus = Type.Object(
  {
    /** `AI_ENABLED` and `ai.enabled` both true. */
    enabled: Type.Boolean(),
    provider: Type.String(),
    /** Masked; the panel shows the host only. */
    baseUrl: NullableString,
    speechBaseUrl: NullableString,
    credentialsConfigured: Type.Boolean(),
    speechCredentialsConfigured: Type.Boolean(),
    capabilities: Type.Array(AiCapabilityStatus),
    budget: Type.Object({
      /** `0` = unlimited. */
      monthlyTokens: Type.Integer(),
      usedTokens: Type.Integer(),
      /** First instant of the budget window, UTC. */
      since: Timestamp,
    }),
    syncTimeoutMs: Type.Integer(),
    storePayloads: Enum(['full', 'redacted', 'none'] as const),
    agent: Type.Object({
      requireConfirmation: Type.Boolean(),
      /** Registry ∩ allow-list ∩ caller permissions, already intersected for this principal. */
      allowedTaskTypes: Type.Array(Type.String()),
    }),
  },
  { $id: 'AiStatus' },
);
export type AiStatus = Static<typeof AiStatus>;

export const AI_RUN_MODES = ['sync', 'async'] as const;
export const AiRunMode = Enum(AI_RUN_MODES);
export type AiRunMode = Static<typeof AiRunMode>;

export const RunAiBody = Type.Object({
  taskKey: AiTaskKey,
  params: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  mode: Type.Optional(Type.Union([AiRunMode], { default: 'sync' })),
});
export type RunAiBody = Static<typeof RunAiBody>;

/** `200` of a `sync` run. */
export const AiRunResult = Type.Object(
  {
    result: Type.Unknown(),
    interactionId: Id,
    usage: AiUsageDto,
  },
  { $id: 'AiRunResult' },
);
export type AiRunResult = Static<typeof AiRunResult>;

/** `202` of an `async` run: the task the panel follows in *Jobs › Tasks*. */
export const AiRunAccepted = Type.Object({ taskId: Id }, { $id: 'AiRunAccepted' });
export type AiRunAccepted = Static<typeof AiRunAccepted>;

export const AiTestBody = Type.Object({ capability: AiCapability });
export type AiTestBody = Static<typeof AiTestBody>;

export const AiTestResult = Type.Object(
  {
    capability: AiCapability,
    ok: Type.Boolean(),
    /** `null` when the call never reached the provider (disabled, unsupported, over budget). */
    interactionId: NullableId,
    /** Problem code of the failure; `null` when `ok`. */
    errorCode: NullableString,
    error: NullableString,
    usage: AiUsageDto,
  },
  { $id: 'AiTestResult' },
);
export type AiTestResult = Static<typeof AiTestResult>;

export const AiFeedbackBody = Type.Object({
  rating: AiRating,
  correction: Type.Optional(Type.String({ maxLength: 10_000 })),
  comment: Type.Optional(Type.String({ maxLength: 2_000 })),
});
export type AiFeedbackBody = Static<typeof AiFeedbackBody>;

export const CreateAiLessonBody = Type.Object({
  taskKey: Type.Optional(Type.Union([Type.String({ maxLength: 120 }), Type.Null()])),
  summary: Type.String({ minLength: 1, maxLength: 500 }),
  instruction: Type.String({ minLength: 1, maxLength: 10_000 }),
  enabled: Type.Optional(Type.Boolean()),
  sourceInteractionId: Type.Optional(Type.Union([Id, Type.Null()])),
});
export type CreateAiLessonBody = Static<typeof CreateAiLessonBody>;

export const UpdateAiLessonBody = Type.Partial(CreateAiLessonBody);
export type UpdateAiLessonBody = Static<typeof UpdateAiLessonBody>;

// --- agent chat ------------------------------------------------------------------------------

/** A tool call the agent wants to run; the panel confirms it by echoing `id`. */
export const AiPendingToolCall = Type.Object({
  id: Type.String({ maxLength: 120 }),
  taskKey: Type.String({ maxLength: 120 }),
  arguments: Type.Unknown(),
});
export type AiPendingToolCall = Static<typeof AiPendingToolCall>;

/**
 * One turn of the transcript the panel keeps and resends (§11.7). An `assistant` turn that asked
 * for tools carries them in `toolCalls`: every provider rejects a `tool` answer whose call is not
 * in the turn before it, so the panel has to send them back along with the answers.
 */
export const AiChatMessage = Type.Object({
  role: Enum(['user', 'assistant', 'tool'] as const),
  content: Type.String({ maxLength: 100_000 }),
  toolCalls: Type.Optional(Type.Array(AiPendingToolCall, { maxItems: 20 })),
  toolCallId: Type.Optional(Type.String({ maxLength: 120 })),
  toolName: Type.Optional(Type.String({ maxLength: 120 })),
});
export type AiChatMessage = Static<typeof AiChatMessage>;

export const AiExecutedToolCall = Type.Object({
  id: Type.String(),
  taskKey: Type.String(),
  taskId: NullableId,
  /** Problem code when the call was refused or its parameters never validated. */
  errorCode: NullableString,
});
export type AiExecutedToolCall = Static<typeof AiExecutedToolCall>;

export const AI_AGENT_STATUSES = ['completed', 'needs_confirmation'] as const;
export const AiAgentStatus = Enum(AI_AGENT_STATUSES);
export type AiAgentStatus = Static<typeof AiAgentStatus>;

/** Result of `ai.agent_chat`; the server keeps no transcript (spec §11.7, day one). */
export const AiAgentResult = Type.Object(
  {
    status: AiAgentStatus,
    conversationId: Id,
    message: Type.String(),
    pendingToolCalls: Type.Array(AiPendingToolCall),
    executedToolCalls: Type.Array(AiExecutedToolCall),
  },
  { $id: 'AiAgentResult' },
);
export type AiAgentResult = Static<typeof AiAgentResult>;
