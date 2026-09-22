/**
 * `ctx.ai` (spec §11.7): the one entry point the rest of the API uses to reach a provider. It owns
 * the choice between running now and queueing a task, dispatches a task key to its handler, and
 * offers the "Test connection" call of the panel. Everything it runs goes through the engine, so
 * gating, deadlines, budget, recording and error mapping are never duplicated here.
 *
 * It is built per request and per job, because it closes over `ctx`: the runner of a worker run has
 * no session, which is exactly why `run()` only checks the permission when there is no task — the
 * check happened when the `tasks` row was created (§9.5).
 */
import sharp from 'sharp';

import type { ChatResult } from '@mjolnir/ai';
import type { MjolnirConfig } from '@mjolnir/config';
import {
  AI_TASK_KEYS,
  type AiCapability,
  type AiRunMode,
  type AiStatus,
  type AiTaskKey,
  type AiTestResult,
  type AiUsageDto,
} from '@mjolnir/schemas';

import { AGENT_TASK_KEY, agentChat, agentTaskKeys, type AgentChatParams } from './agent.js';
import {
  analyzeImage,
  synthesize,
  transcribe,
  type AiHandlerOptions,
  type AnalyzeImageParams,
  type SynthesizeParams,
  type TranscribeParams,
} from './capabilities.js';
import { createAiEngine, hostOf, requesterId, type AiEngine, type AiSettings } from './engine.js';
import {
  blankToUndefined,
  type AiCallOutcome,
  type AiChatRequest,
  type AiCallMeta,
  type AiRunner,
  type AiRunOptions,
  type AiRunOutcome,
} from '../../lib/ai.js';
import type { RequestContext } from '../../lib/context.js';
import type { JobsRegistry, TaskDefinition } from '../../lib/jobs-registry.js';
import { AppError } from '../../lib/problem.js';
import type { Stores } from '../../stores/index.js';
import { enqueueTask, validateParams } from '../jobs/service.js';

/** It writes a file and calls no provider, so it only exists as a task (§11.7). */
const LEARNING_EXPORT_TASK_KEY = 'ai.learning.export';

const NO_USAGE: AiUsageDto = { inputTokens: 0, outputTokens: 0, durationMs: 0 };

export interface AiRunnerDeps {
  config: MjolnirConfig;
  registry: JobsRegistry;
  stores: Stores;
  /** Deferred like the engine's: `ctx` is a self-referential literal at both build sites. */
  context: () => RequestContext;
}

/** A 64×64 flat-colour PNG, so the vision test sends a real image without shipping a fixture. */
function testImage(): Promise<Buffer> {
  return sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 32, g: 96, b: 192 } },
  })
    .png()
    .toBuffer();
}

/** One second of a 440 Hz tone as 16-bit mono PCM: enough for a provider to answer something. */
function testAudio(sampleRate = 16_000, frequency = 440): Buffer {
  const samples = sampleRate;
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i += 1) {
    const value = Math.sin((2 * Math.PI * frequency * i) / sampleRate) * 12_000;
    data.writeInt16LE(Math.round(value), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

export function createAiRunner(deps: AiRunnerDeps): AiRunner {
  const engine: AiEngine = createAiEngine({ config: deps.config, context: deps.context });

  /** A task type that is one of the AI ones; anything else is not this module's to run. */
  function aiTask(taskKey: string): TaskDefinition {
    const definition = deps.registry.tasks.get(taskKey);
    if (!definition || !AI_TASK_KEYS.includes(taskKey as AiTaskKey)) {
      throw new AppError({ status: 404, code: 'unknown_task_type', detail: taskKey });
    }
    return definition;
  }

  function dispatch(
    ctx: RequestContext,
    taskKey: string,
    params: Record<string, unknown>,
    options: AiHandlerOptions,
  ): Promise<AiCallOutcome<unknown>> {
    switch (taskKey) {
      case 'ai.analyze_image':
        return analyzeImage(ctx, engine, params as AnalyzeImageParams, options);
      case 'ai.transcribe':
        return transcribe(ctx, engine, params as TranscribeParams, options);
      case 'ai.synthesize':
        return synthesize(ctx, engine, params as SynthesizeParams, options);
      case AGENT_TASK_KEY:
        return agentChat(
          ctx,
          engine,
          { registry: deps.registry, stores: deps.stores },
          params as AgentChatParams,
          options,
        );
      default:
        // `ai.learning.export` included: it calls no provider and runs from its own task handler.
        throw new AppError({ status: 404, code: 'unknown_task_type', detail: taskKey });
    }
  }

  async function run(
    taskKey: string,
    params: Record<string, unknown>,
    options: AiRunOptions = {},
  ): Promise<AiRunOutcome> {
    const ctx = deps.context();
    const definition = aiTask(taskKey);
    // On the worker the principal is the job's, and the permission was checked at request time.
    if (!options.task) ctx.require(definition.permission);
    const validated = validateParams(definition, params, '/body/params');

    const mode: AiRunMode = options.task
      ? 'sync'
      : taskKey === LEARNING_EXPORT_TASK_KEY
        ? 'async'
        : (options.mode ?? 'sync');

    if (mode === 'async') {
      const row = await enqueueTask(ctx, deps, {
        taskKey,
        name: options.name ?? definition.description,
        params: validated,
        origin: options.origin ?? (ctx.principal.kind === 'api_key' ? 'api' : 'manual'),
        requestedBy: requesterId(ctx),
      });
      return { mode: 'async', taskId: row.id };
    }

    const settings = await engine.settings();
    const meta: AiCallMeta = {
      taskKey,
      ...(options.taskId !== undefined ? { taskId: options.taskId } : {}),
      ...(options.conversationId !== undefined ? { conversationId: options.conversationId } : {}),
    };
    const handlerOptions: AiHandlerOptions = {
      meta,
      // A task run is bounded by the task's own timeout; a synchronous one by `ai.sync_timeout_ms`.
      ...(options.task ? { task: options.task } : { deadlineMs: settings.syncTimeoutMs }),
    };
    const outcome = await dispatch(ctx, taskKey, validated, handlerOptions);
    return {
      mode: 'sync',
      result: outcome.result,
      interactionId: outcome.interactionId,
      usage: outcome.usage,
    };
  }

  async function chat(
    input: AiChatRequest,
    meta: AiCallMeta = {},
  ): Promise<AiCallOutcome<ChatResult>> {
    const settings = await engine.settings();
    return engine.call<ChatResult>({
      capability: 'chat',
      kind: meta.kind ?? 'chat',
      // Mirrors what the provider receives; `store_payloads` decides how much of it is kept.
      request: {
        messages: input.messages.map((message) => ({
          role: message.role,
          content: message.content,
        })),
        ...(input.tools ? { tools: input.tools.map((tool) => tool.name) } : {}),
      },
      meta,
      deadlineMs: settings.syncTimeoutMs,
      async invoke({ driver, model, signal }) {
        if (!driver.chat) {
          throw new AppError({ status: 422, code: 'ai_capability_unsupported', detail: 'chat' });
        }
        const result = await driver.chat({ ...input, signal });
        return {
          result,
          usage: result.usage,
          model: result.model || model,
          response: { content: result.message.content },
        };
      },
    });
  }

  async function status(): Promise<AiStatus> {
    const ctx = deps.context();
    const { settings, resolved } = await engine.resolve();
    const [capabilities, budget] = await Promise.all([
      engine.capabilityStatuses(),
      engine.budget(),
    ]);
    return {
      enabled: deps.config.AI_ENABLED && settings.enabled,
      provider: resolved.driver,
      // Only the host: the path of a self-hosted provider is as internal as its credentials.
      baseUrl: hostOf(resolved.baseUrl),
      speechBaseUrl: hostOf(resolved.speechBaseUrl),
      credentialsConfigured: blankToUndefined(resolved.apiKey) !== undefined,
      speechCredentialsConfigured: blankToUndefined(resolved.speechApiKey) !== undefined,
      capabilities,
      budget: {
        monthlyTokens: budget.monthlyTokens,
        usedTokens: budget.usedTokens,
        since: budget.since.toISOString(),
      },
      syncTimeoutMs: settings.syncTimeoutMs,
      storePayloads: settings.storePayloads,
      agent: {
        requireConfirmation: settings.agentRequireConfirmation,
        allowedTaskTypes: agentTaskKeys(ctx, deps.registry, settings),
      },
    };
  }

  /** The smallest call that proves a capability works, with payloads built here, never a file. */
  async function probe(
    capability: AiCapability,
    settings: AiSettings,
    onRecorded: (interactionId: string) => void,
  ): Promise<AiCallOutcome<unknown>> {
    const deadlineMs = settings.syncTimeoutMs;
    const common = { meta: { kind: 'test' } as AiCallMeta, deadlineMs, onRecorded };
    switch (capability) {
      case 'chat':
      case 'agent':
        return engine.call({
          capability,
          kind: 'test',
          request: { prompt: 'ping' },
          ...common,
          async invoke({ driver, model, signal }) {
            if (!driver.chat) {
              throw new AppError({
                status: 422,
                code: 'ai_capability_unsupported',
                detail: capability,
              });
            }
            const result = await driver.chat({
              system: 'You are a connection test. Answer with the single word "pong".',
              messages: [{ role: 'user', content: 'ping' }],
              maxTokens: 16,
              signal,
            });
            return {
              result: { text: result.message.content },
              usage: result.usage,
              model: result.model || model,
            };
          },
        });
      case 'vision': {
        const image = await testImage();
        return engine.call({
          capability,
          kind: 'test',
          request: { prompt: 'test image', mimeType: 'image/png', bytes: image.length },
          ...common,
          async invoke({ driver, model, signal }) {
            if (!driver.analyzeImage) {
              throw new AppError({
                status: 422,
                code: 'ai_capability_unsupported',
                detail: 'vision',
              });
            }
            const analysis = await driver.analyzeImage({
              image,
              mimeType: 'image/png',
              prompt: 'Describe this image in one short sentence.',
              signal,
            });
            return {
              result: { text: analysis.text },
              usage: analysis.usage,
              model: analysis.model || model,
            };
          },
        });
      }
      case 'stt': {
        const audio = testAudio();
        return engine.call({
          capability,
          kind: 'test',
          request: { mimeType: 'audio/wav', bytes: audio.length },
          ...common,
          async invoke({ driver, model, signal }) {
            if (!driver.transcribe) {
              throw new AppError({ status: 422, code: 'ai_capability_unsupported', detail: 'stt' });
            }
            const transcription = await driver.transcribe({
              audio,
              mimeType: 'audio/wav',
              signal,
            });
            return {
              result: { text: transcription.text },
              usage: transcription.usage,
              model: transcription.model || model,
            };
          },
        });
      }
      case 'tts': {
        const text = 'This is a test of the speech synthesis.';
        return engine.call({
          capability,
          kind: 'test',
          request: { text, characters: text.length, format: 'mp3' },
          ...common,
          async invoke({ driver, model, signal }) {
            if (!driver.synthesize) {
              throw new AppError({ status: 422, code: 'ai_capability_unsupported', detail: 'tts' });
            }
            const speech = await driver.synthesize({
              text,
              locale: deps.context().locale,
              format: 'mp3',
              signal,
            });
            // The audio of a test is thrown away; only its shape is recorded.
            return {
              result: { mimeType: speech.mimeType, bytes: speech.audio.length },
              usage: speech.usage,
              model: speech.model || model,
              response: { mimeType: speech.mimeType, bytes: speech.audio.length },
            };
          },
        });
      }
    }
  }

  async function test(capability: AiCapability): Promise<AiTestResult> {
    const ctx = deps.context();
    const settings = await engine.settings();
    // A gating failure records nothing, so the id is reported as it is known, not as it is returned.
    let interactionId: string | null = null;
    try {
      const outcome = await probe(capability, settings, (id) => {
        interactionId = id;
      });
      await ctx.audit({
        action: 'ai.test_run',
        entityType: 'ai_interaction',
        entityId: outcome.interactionId,
        after: { capability, ok: true },
      });
      return {
        capability,
        ok: true,
        interactionId: outcome.interactionId,
        errorCode: null,
        error: null,
        usage: outcome.usage,
      };
    } catch (err) {
      // The point of this route is to report the failure to the panel, so it is answered, not
      // rethrown; anything that is not a Problem is logged as the unexpected error it is.
      const problem = err instanceof AppError ? err : null;
      if (!problem) ctx.log.error({ err, capability }, 'ai connection test failed');
      const raw = problem?.detail ?? (err instanceof Error ? err.message : String(err));
      await ctx.audit({
        action: 'ai.test_run',
        entityType: 'ai_interaction',
        entityId: interactionId,
        after: { capability, ok: false, errorCode: problem?.code ?? 'internal_error' },
      });
      return {
        capability,
        ok: false,
        interactionId,
        errorCode: problem?.code ?? 'internal_error',
        error: await engine.mask(raw),
        usage: NO_USAGE,
      };
    }
  }

  return {
    enabled: () => engine.enabled(),
    capabilities: () => engine.usableCapabilities(),
    status,
    run,
    chat,
    test,
  };
}
