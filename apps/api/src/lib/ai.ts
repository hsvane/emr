/**
 * The AI runner's contract (spec §11.7): what `ctx.ai` offers and the pure helpers the
 * implementation shares with its callers. The implementation lives in `modules/ai/runner.ts`
 * because it needs the capability handlers, the agent and `enqueueTask`; keeping the types here
 * lets `lib/context.ts` name `ctx.ai` without `lib/` depending on a module.
 */
import type { ChatInput, ChatResult } from '@mjolnir/ai';
import type {
  AiCapability,
  AiInteractionKind,
  AiRunMode,
  AiStatus,
  AiStorePayloads,
  AiTestResult,
  AiUsageDto,
} from '@mjolnir/schemas';

import type { TaskContext } from './jobs-registry.js';
import { REDACTED } from './settings.js';

/**
 * What a capability handler may use of the running task: progress, cancellation and the result
 * file. A `sync` run passes nothing, so every handler must work without it.
 */
export type AiTaskSink = Pick<TaskContext, 'progress' | 'log' | 'signal' | 'storeResult'>;

/** Correlation and cancellation of one provider call; none of it reaches the provider. */
export interface AiCallMeta {
  kind?: AiInteractionKind;
  taskKey?: string;
  taskId?: string;
  conversationId?: string;
  signal?: AbortSignal;
}

export interface AiCallOutcome<T> {
  result: T;
  /** The `ai_interactions` row this call wrote; the panel rates it by this id. */
  interactionId: string;
  usage: AiUsageDto;
}

export interface AiRunOptions {
  /** `sync` runs inline under `ai.sync_timeout_ms`; `async` creates a task (§11.7). */
  mode?: AiRunMode;
  /** Set by the task handler so the interaction row links back to its `tasks` row. */
  taskId?: string;
  task?: AiTaskSink;
  conversationId?: string;
  /** Title of the `tasks` row an `async` run creates; defaults to the task type's description. */
  name?: string;
  /** `agent` when a tool call requested the run; otherwise derived from the principal. */
  origin?: 'manual' | 'api' | 'agent';
}

export type AiRunOutcome =
  | { mode: 'sync'; result: unknown; interactionId: string; usage: AiUsageDto }
  | { mode: 'async'; taskId: string };

/** A chat completion without the caller having to own the abort signal. */
export type AiChatRequest = Omit<ChatInput, 'signal'>;

/**
 * `ctx.ai` (spec §11.7). Every method gates in the order of §11.7 before touching a provider and
 * records one `ai_interactions` row per call, succeeded or failed.
 */
export interface AiRunner {
  /** `AI_ENABLED` and the tenant's `ai.enabled`; `false` hides the panel's *AI* section. */
  enabled(): Promise<boolean>;
  /** Capabilities usable right now: enabled, supported by the driver and configured. */
  capabilities(): Promise<AiCapability[]>;
  status(): Promise<AiStatus>;
  run(
    taskKey: string,
    params: Record<string, unknown>,
    options?: AiRunOptions,
  ): Promise<AiRunOutcome>;
  /** One chat completion; the agent and Stage 11's `llm` translation driver call it directly. */
  chat(input: AiChatRequest, meta?: AiCallMeta): Promise<AiCallOutcome<ChatResult>>;
  /** Minimal call per capability for the panel's "Test connection"; records `kind = test`. */
  test(capability: AiCapability): Promise<AiTestResult>;
}

/** First instant of the current budget month, UTC (spec §11.7 `ai.monthly_token_budget`). */
export function budgetWindowStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** Empty strings in the settings mean "not set", so they must not shadow the platform value. */
export function blankToUndefined(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

const MAX_REDACT_DEPTH = 8;

function redactDeep(value: unknown, depth: number): unknown {
  if (depth > MAX_REDACT_DEPTH) return REDACTED;
  if (typeof value === 'string') return value.length === 0 ? value : REDACTED;
  if (Array.isArray(value)) return value.map((entry) => redactDeep(entry, depth + 1));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
        key,
        redactDeep(entry, depth + 1),
      ]),
    );
  }
  // Numbers, booleans and null carry no content worth hiding; they keep the row readable.
  return value;
}

/**
 * Applies `ai.store_payloads` to a request or response summary before it reaches
 * `ai_interactions` (spec §11.7): `full` stores it, `redacted` keeps the shape and replaces every
 * string, `none` stores nothing. Callers pass JSON-safe summaries, never buffers.
 */
export function redactPayload(value: unknown, mode: AiStorePayloads): unknown {
  if (mode === 'none') return null;
  if (mode === 'full') return value ?? null;
  return value === undefined ? null : redactDeep(value, 0);
}
