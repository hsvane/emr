/**
 * The AI engine (spec §11.7): the tenant's `ai.*` settings, the driver they resolve to, the
 * gating chain every capability passes and the `ai_interactions` row every provider call leaves
 * behind. The capability handlers, the agent and the runner all call through `call()`, so
 * gating, deadlines, budget accounting, recording and error mapping live in exactly one place.
 */
import {
  AiProviderError,
  createAiDriver,
  resolveAiConfig,
  type AiDriver,
  type AiFetch,
  type AiPlatformConfig,
  type AiTenantSettings,
  type AiUsage,
  type ResolvedAiConfig,
} from '@mjolnir/ai';
import { splitList, type MjolnirConfig } from '@mjolnir/config';
import { newId } from '@mjolnir/db';
import type {
  AiCapability,
  AiCapabilityStatus,
  AiFeature,
  AiInteractionKind,
  AiInteractionStatus,
  AiModels,
  AiProvider,
  AiStorePayloads,
  AiUsageDto,
} from '@mjolnir/schemas';

import { insertInteraction, sumTokensSince } from './repository.js';
import {
  blankToUndefined,
  budgetWindowStart,
  redactPayload,
  type AiCallMeta,
  type AiCallOutcome,
} from '../../lib/ai.js';
import type { RequestContext } from '../../lib/context.js';
import { perf } from '../../lib/perf.js';
import { AppError } from '../../lib/problem.js';
import { safeFetch, SafeFetchError, type SafeFetchOptions } from '../../lib/safe-fetch.js';
import { SECRET_MASK } from '../../lib/settings.js';

/** Drops the keys whose value is `undefined`; `exactOptionalPropertyTypes` rejects them. */
function compact<T extends object>(values: T): { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };
}

/** The `ai` settings group (§11.4), already decrypted and with empty strings read as "not set". */
export interface AiSettings {
  enabled: boolean;
  provider: AiProvider;
  providerBaseUrl: string | undefined;
  providerCredentials: string | undefined;
  speechBaseUrl: string | undefined;
  speechCredentials: string | undefined;
  models: AiModels;
  features: AiFeature[];
  agentAllowedTaskTypes: string[];
  agentRequireConfirmation: boolean;
  syncTimeoutMs: number;
  monthlyTokenBudget: number;
  storePayloads: AiStorePayloads;
  retentionDays: number;
  autoLessons: boolean;
  fewShotExamples: number;
}

async function readAiSettings(ctx: RequestContext): Promise<AiSettings> {
  const { settings } = ctx;
  const [
    enabled,
    provider,
    providerBaseUrl,
    providerCredentials,
    speechBaseUrl,
    speechCredentials,
    models,
    features,
    agentAllowedTaskTypes,
    agentRequireConfirmation,
    syncTimeoutMs,
    monthlyTokenBudget,
    storePayloads,
    retentionDays,
    autoLessons,
    fewShotExamples,
  ] = await Promise.all([
    settings.get<boolean>('ai.enabled'),
    settings.get<AiProvider>('ai.provider'),
    settings.get<string>('ai.provider_base_url'),
    settings.get<string>('ai.provider_credentials'),
    settings.get<string>('ai.speech_base_url'),
    settings.get<string>('ai.speech_credentials'),
    settings.get<AiModels>('ai.models'),
    settings.get<AiFeature[]>('ai.features'),
    settings.get<string[]>('ai.agent.allowed_task_types'),
    settings.get<boolean>('ai.agent.require_confirmation'),
    settings.get<number>('ai.sync_timeout_ms'),
    settings.get<number>('ai.monthly_token_budget'),
    settings.get<AiStorePayloads>('ai.store_payloads'),
    settings.get<number>('ai.retention_days'),
    settings.get<boolean>('ai.learning.auto_lessons'),
    settings.get<number>('ai.learning.few_shot_examples'),
  ]);
  return {
    enabled,
    provider,
    providerBaseUrl: blankToUndefined(providerBaseUrl),
    providerCredentials: blankToUndefined(providerCredentials),
    speechBaseUrl: blankToUndefined(speechBaseUrl),
    speechCredentials: blankToUndefined(speechCredentials),
    models: models ?? {},
    features: features ?? [],
    agentAllowedTaskTypes: agentAllowedTaskTypes ?? [],
    agentRequireConfirmation,
    syncTimeoutMs,
    monthlyTokenBudget,
    storePayloads,
    retentionDays,
    autoLessons,
    fewShotExamples,
  };
}

/** The `AI_*` keys as `packages/ai` wants them, with the fallbacks documented in §5.3. */
export function platformAiConfig(config: MjolnirConfig): AiPlatformConfig {
  const baseUrl = blankToUndefined(config.AI_BASE_URL);
  const apiKey = blankToUndefined(config.AI_API_KEY);
  const chatModel = blankToUndefined(config.AI_CHAT_MODEL);
  return compact({
    driver: config.AI_DRIVER,
    baseUrl,
    apiKey,
    speechBaseUrl: blankToUndefined(config.AI_SPEECH_BASE_URL) ?? baseUrl,
    speechApiKey: blankToUndefined(config.AI_SPEECH_API_KEY) ?? apiKey,
    chatModel,
    visionModel: blankToUndefined(config.AI_VISION_MODEL) ?? chatModel,
    sttModel: blankToUndefined(config.AI_STT_MODEL),
    ttsModel: blankToUndefined(config.AI_TTS_MODEL),
  });
}

function tenantAiSettings(settings: AiSettings): AiTenantSettings {
  return compact({
    provider: settings.provider,
    providerBaseUrl: settings.providerBaseUrl,
    providerCredentials: settings.providerCredentials,
    speechBaseUrl: settings.speechBaseUrl,
    speechCredentials: settings.speechCredentials,
    models: compact({
      chat: blankToUndefined(settings.models.chat),
      vision: blankToUndefined(settings.models.vision),
      stt: blankToUndefined(settings.models.stt),
      tts: blankToUndefined(settings.models.tts),
    }),
  });
}

/** Everything one tenant's AI resolves to, read once per context. */
export interface AiResolution {
  settings: AiSettings;
  /** Platform merged with tenant (`resolveAiConfig`); also what `GET /v1/ai/status` reports. */
  resolved: ResolvedAiConfig;
  driver: AiDriver;
  /** The driver has the base URL or key it needs to reach a provider at all. */
  configured: boolean;
}

/** `agent` needs both tool calling and chat; the rest map one to one onto `driver.supports`. */
export function capabilitySupported(driver: AiDriver, capability: AiCapability): boolean {
  switch (capability) {
    case 'chat':
      return driver.supports.chat;
    case 'vision':
      return driver.supports.vision;
    case 'stt':
      return driver.supports.stt;
    case 'tts':
      return driver.supports.tts;
    case 'agent':
      return driver.supports.tools && driver.supports.chat;
  }
}

/**
 * Whether the merged configuration can reach a provider: `openai-compatible` needs a base URL,
 * `anthropic` an API key, and `none` is never configured.
 */
export function isConfigured(resolved: ResolvedAiConfig): boolean {
  switch (resolved.driver) {
    case 'none':
      return false;
    case 'openai-compatible':
      return blankToUndefined(resolved.baseUrl) !== undefined;
    case 'anthropic':
      return blankToUndefined(resolved.apiKey) !== undefined;
  }
}

/** The model a capability uses; vision falls back to the chat model (§5.3). */
export function modelFor(resolved: ResolvedAiConfig, capability: AiCapability): string {
  switch (capability) {
    case 'vision':
      return resolved.visionModel ?? resolved.chatModel ?? '';
    case 'stt':
      return resolved.sttModel ?? '';
    case 'tts':
      return resolved.ttsModel ?? '';
    case 'chat':
    case 'agent':
      return resolved.chatModel ?? '';
  }
}

/** `chat` is not opt-in per tenant (§11.7); the other capabilities are members of `ai.features`. */
export function featureEnabled(settings: AiSettings, capability: AiCapability): boolean {
  return capability === 'chat' || settings.features.includes(capability);
}

/** Scheme and host of a provider URL, so the panel can show where calls go without the path. */
export function hostOf(url: string | undefined): string | null {
  const value = blankToUndefined(url);
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

/** Who asked, for `ai_interactions.requested_by`; an impersonator is a platform user (§6.6). */
export function requesterId(ctx: RequestContext): string | null {
  return ctx.principal.kind === 'user' ? ctx.principal.id : null;
}

/**
 * The `AiFetch` every driver receives: outbound HTTP always goes through `safeFetch`, so provider
 * calls are SSRF-guarded, timed out and body-capped (hard rule 14, §14.5). `AI_ALLOW_HOSTS` is the
 * operator's list of self-hosted model servers that may sit on a private or loopback address; it
 * is passed here and nowhere else, so nothing but an AI call can reach them, and a tenant pointing
 * `ai.provider_base_url` at an internal host still gets `blocked_host` unless the operator agreed.
 */
export function aiFetch(timeoutMs: number, allowHosts: string[]): AiFetch {
  return (url, init) =>
    safeFetch(url, {
      method: init.method,
      headers: init.headers,
      timeoutMs,
      allowHosts,
      // `AiHttpRequestInit` is structural, so its `FormData` is a different declaration of the
      // same runtime object than the one `RequestInit` names here.
      ...(init.body !== undefined
        ? { body: init.body as unknown as NonNullable<SafeFetchOptions['body']> }
        : {}),
      ...(init.signal !== undefined ? { signal: init.signal } : {}),
    });
}

/** First instant of the next budget month, UTC; the `Retry-After` of `ai_budget_exceeded`. */
function nextBudgetWindow(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

/** One `ai_interactions` row, as the engine and its callers describe it. */
export interface AiRecordEntry {
  kind: AiInteractionKind;
  provider: string;
  model: string;
  /** JSON-safe summaries, never buffers; `ai.store_payloads` is applied here (§11.7). */
  request?: unknown;
  response?: unknown;
  usage?: Partial<AiUsage>;
  durationMs: number;
  status: AiInteractionStatus;
  errorCode?: string | null;
  error?: string | null;
  taskKey?: string | null;
  taskId?: string | null;
  conversationId?: string | null;
}

export interface AiCallProduct<T> {
  result: T;
  usage: AiUsage;
  model: string;
  /** Stored as `response`; defaults to `result` when the result is already JSON-safe. */
  response?: unknown;
}

export interface AiCallInput<T> {
  capability: AiCapability;
  kind: AiInteractionKind;
  /** JSON-safe summary of what was sent, e.g. `{ prompt, mimeType, bytes }`. */
  request: unknown;
  /** Wall-clock budget of the whole call; a `sync` run passes `ai.sync_timeout_ms`. */
  deadlineMs?: number;
  meta?: AiCallMeta;
  /**
   * Receives the `ai_interactions` id as soon as the row exists, on success and on failure. The
   * panel's "Test connection" reports the id of a failed call too, which `call()` cannot return.
   */
  onRecorded?(interactionId: string): void;
  invoke(args: {
    driver: AiDriver;
    resolution: AiResolution;
    model: string;
    signal: AbortSignal;
  }): Promise<AiCallProduct<T>>;
}

export interface AiEngineDeps {
  config: MjolnirConfig;
  /**
   * Deferred: both `plugins/ctx.ts` and `jobs/runtime.ts` build `ctx` as a self-referential
   * literal, so the engine may only reach for it inside a method body.
   */
  context: () => RequestContext;
}

export interface AiEngine {
  settings(): Promise<AiSettings>;
  /** The merged configuration and its driver, resolved once per context. */
  resolve(): Promise<AiResolution>;
  /** `AI_ENABLED` and the tenant's `ai.enabled`. */
  enabled(): Promise<boolean>;
  /** The gating chain of §11.7; throws the Problem of the first gate that fails. */
  ensure(capability: AiCapability): Promise<AiResolution>;
  /** Per-capability effective configuration for `GET /v1/ai/status`. */
  capabilityStatuses(): Promise<AiCapabilityStatus[]>;
  /** Capabilities usable right now: enabled, supported and configured. */
  usableCapabilities(): Promise<AiCapability[]>;
  /** Tokens spent in the current budget window and the window's start. */
  budget(): Promise<{ monthlyTokens: number; usedTokens: number; since: Date }>;
  /** Writes one `ai_interactions` row, the service-log line and the perf events. */
  record(entry: AiRecordEntry): Promise<string>;
  /** Gates, times and records one provider call, whatever its outcome. */
  call<T>(input: AiCallInput<T>): Promise<AiCallOutcome<T>>;
  /** Replaces the resolved credentials wherever they leaked into `text` (hard rule 7). */
  mask(text: string): Promise<string>;
}

const ALL_CAPABILITIES: readonly AiCapability[] = ['chat', 'vision', 'stt', 'tts', 'agent'];

export function createAiEngine(deps: AiEngineDeps): AiEngine {
  let resolution: Promise<AiResolution> | undefined;

  async function resolve(): Promise<AiResolution> {
    resolution ??= (async () => {
      const settings = await readAiSettings(deps.context());
      const resolved = resolveAiConfig(platformAiConfig(deps.config), tenantAiSettings(settings));
      const driver = createAiDriver({
        ...resolved,
        fetch: aiFetch(deps.config.AI_TIMEOUT_MS, splitList(deps.config.AI_ALLOW_HOSTS)),
      });
      return { settings, resolved, driver, configured: isConfigured(resolved) };
    })();
    return resolution;
  }

  async function mask(text: string): Promise<string> {
    const { resolved } = await resolve();
    let masked = text;
    for (const secret of [resolved.apiKey, resolved.speechApiKey]) {
      if (secret && secret.length >= 8) masked = masked.split(secret).join(SECRET_MASK);
    }
    return masked;
  }

  async function budget(): Promise<{ monthlyTokens: number; usedTokens: number; since: Date }> {
    const ctx = deps.context();
    const { settings } = await resolve();
    const since = budgetWindowStart(new Date());
    // Failed calls count too: the provider billed them.
    const usedTokens = await sumTokensSince(ctx.db.read, since);
    return { monthlyTokens: settings.monthlyTokenBudget, usedTokens, since };
  }

  async function record(entry: AiRecordEntry): Promise<string> {
    const ctx = deps.context();
    const { settings } = await resolve();
    const id = newId();
    const inputTokens = Math.max(0, Math.round(entry.usage?.inputTokens ?? 0));
    const outputTokens = Math.max(0, Math.round(entry.usage?.outputTokens ?? 0));
    const durationMs = Math.max(0, Math.round(entry.durationMs));
    await insertInteraction(ctx.db.write, {
      id,
      kind: entry.kind,
      taskKey: entry.taskKey ?? null,
      taskId: entry.taskId ?? null,
      conversationId: entry.conversationId ?? null,
      provider: entry.provider,
      model: entry.model,
      request: redactPayload(entry.request, settings.storePayloads),
      response: redactPayload(entry.response, settings.storePayloads),
      inputTokens,
      outputTokens,
      durationMs,
      status: entry.status,
      errorCode: entry.errorCode ?? null,
      error: entry.error ?? null,
      requestedBy: requesterId(ctx),
      createdAt: new Date(),
    });
    const fields = {
      interactionId: id,
      kind: entry.kind,
      taskKey: entry.taskKey ?? null,
      provider: entry.provider,
      model: entry.model,
      status: entry.status,
      inputTokens,
      outputTokens,
      durationMs,
    };
    // Counts and timings only: the prompt and the answer never reach the service log (§17.2).
    ctx.log.info(fields, 'ai call');
    perf.record('ai.slow', fields);
    perf.record('ai.high_tokens', { ...fields, tokens: inputTokens + outputTokens });
    return id;
  }

  async function ensure(capability: AiCapability): Promise<AiResolution> {
    const current = await resolve();
    if (!deps.config.AI_ENABLED || !current.settings.enabled) {
      throw new AppError({ status: 403, code: 'ai_disabled' });
    }
    if (!featureEnabled(current.settings, capability)) {
      throw new AppError({ status: 403, code: 'ai_feature_disabled', detail: capability });
    }
    // Before `supports`: the `none` driver supports nothing, and "not configured" is the truth.
    if (!current.configured) {
      throw new AppError({ status: 422, code: 'ai_provider_not_configured', detail: capability });
    }
    if (!capabilitySupported(current.driver, capability)) {
      throw new AppError({ status: 422, code: 'ai_capability_unsupported', detail: capability });
    }
    const { monthlyTokens, usedTokens } = await budget();
    if (monthlyTokens > 0 && usedTokens >= monthlyTokens) {
      const retryAfter = Math.ceil((nextBudgetWindow(new Date()).getTime() - Date.now()) / 1000);
      throw new AppError({
        status: 429,
        code: 'ai_budget_exceeded',
        headers: { 'retry-after': String(Math.max(1, retryAfter)) },
      });
    }
    return current;
  }

  /**
   * Maps a provider failure to the row status and the Problem the caller sees. Cancellation and
   * anything unexpected keep their original error (hard rule 13); only a timeout and a provider
   * response become a Problem of their own.
   */
  async function classify(
    err: unknown,
    callerSignal: AbortSignal | undefined,
  ): Promise<{ status: AiInteractionStatus; code: string; message: string; problem?: AppError }> {
    const message = await mask(err instanceof Error ? err.message : String(err));
    if (callerSignal?.aborted) return { status: 'cancelled', code: 'cancelled', message };
    if (
      (err instanceof SafeFetchError && err.code === 'timeout') ||
      (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError'))
    ) {
      return {
        status: 'timeout',
        code: 'ai_timeout',
        message,
        problem: new AppError({ status: 504, code: 'ai_timeout', cause: err }),
      };
    }
    if (err instanceof AiProviderError) {
      return {
        status: 'failed',
        code: 'service_unavailable',
        message,
        problem: new AppError({
          status: 502,
          code: 'service_unavailable',
          detail: message,
          cause: err,
        }),
      };
    }
    if (err instanceof AppError) return { status: 'failed', code: err.code, message };
    return { status: 'failed', code: 'internal_error', message };
  }

  async function call<T>(input: AiCallInput<T>): Promise<AiCallOutcome<T>> {
    const current = await ensure(input.capability);
    const model = modelFor(current.resolved, input.capability);
    const signals: AbortSignal[] = [];
    if (input.meta?.signal) signals.push(input.meta.signal);
    if (input.deadlineMs !== undefined) signals.push(AbortSignal.timeout(input.deadlineMs));
    const signal =
      signals.length === 0
        ? new AbortController().signal
        : signals.length === 1
          ? (signals[0] as AbortSignal)
          : AbortSignal.any(signals);
    const startedAt = Date.now();
    const common = {
      kind: input.meta?.kind ?? input.kind,
      provider: current.driver.name,
      taskKey: input.meta?.taskKey ?? null,
      taskId: input.meta?.taskId ?? null,
      conversationId: input.meta?.conversationId ?? null,
      request: input.request,
    } satisfies Partial<AiRecordEntry>;

    let product: AiCallProduct<T>;
    try {
      product = await input.invoke({ driver: current.driver, resolution: current, model, signal });
    } catch (err) {
      const failure = await classify(err, input.meta?.signal);
      try {
        const failedId = await record({
          ...common,
          model,
          durationMs: Date.now() - startedAt,
          status: failure.status,
          errorCode: failure.code,
          error: failure.message,
        });
        input.onRecorded?.(failedId);
      } catch (recordErr) {
        // The provider failure is the one the caller must see; the write failure is logged here.
        deps.context().log.error({ err: recordErr }, 'failed to record ai interaction');
      }
      throw failure.problem ?? err;
    }

    const usage: AiUsageDto = {
      inputTokens: Math.max(0, Math.round(product.usage.inputTokens)),
      outputTokens: Math.max(0, Math.round(product.usage.outputTokens)),
      durationMs: Math.max(0, Math.round(product.usage.durationMs || Date.now() - startedAt)),
    };
    const interactionId = await record({
      ...common,
      model: product.model || model,
      response: product.response ?? product.result,
      usage,
      durationMs: usage.durationMs,
      status: 'succeeded',
    });
    input.onRecorded?.(interactionId);
    return { result: product.result, interactionId, usage };
  }

  async function capabilityStatuses(): Promise<AiCapabilityStatus[]> {
    const current = await resolve();
    return ALL_CAPABILITIES.map((capability) => {
      const model = modelFor(current.resolved, capability);
      return {
        capability,
        enabled: featureEnabled(current.settings, capability),
        supported: capabilitySupported(current.driver, capability),
        // Speech needs its own server when one is configured; otherwise the chat one serves.
        configured: current.configured && model.length > 0,
        model: model.length > 0 ? model : null,
      };
    });
  }

  return {
    settings: async () => (await resolve()).settings,
    resolve,
    async enabled() {
      if (!deps.config.AI_ENABLED) return false;
      return (await resolve()).settings.enabled;
    },
    ensure,
    capabilityStatuses,
    async usableCapabilities() {
      if (!(await this.enabled())) return [];
      const statuses = await capabilityStatuses();
      return statuses
        .filter((status) => status.enabled && status.supported && status.configured)
        .map((status) => status.capability);
    },
    budget,
    record,
    call,
    mask,
  };
}
