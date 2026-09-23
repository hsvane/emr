/**
 * AI unit tests (spec §11.7, plan Stage 12): the gating chain and its codes, budget accounting,
 * the bounded system prompt, `ai.store_payloads` redaction and the agent's tool-set intersection.
 * The repository is mocked, so none of this needs a database; the integration side lives in
 * `ai.test.ts`.
 */
import { Type } from '@sinclair/typebox';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { MjolnirConfig } from '@mjolnir/config';

import { exampleConfig } from './helpers.js';
import { budgetWindowStart, redactPayload } from '../src/lib/ai.js';
import type { RequestContext } from '../src/lib/context.js';
import type { JobsRegistry, TaskDefinition } from '../src/lib/jobs-registry.js';
import { AppError } from '../src/lib/problem.js';
import { REDACTED } from '../src/lib/settings.js';
import { agentTaskKeys } from '../src/modules/ai/agent.js';
import { createAiEngine, type AiSettings } from '../src/modules/ai/engine.js';
import {
  EXAMPLE_CHARACTER_BUDGET,
  LESSON_CHARACTER_BUDGET,
  buildSystemPrompt,
  promptLessons,
} from '../src/modules/ai/learning.js';
import type * as RepositoryModule from '../src/modules/ai/repository.js';
import type { AiInteractionRow, AiLessonRow } from '../src/modules/ai/repository.js';

const repo = vi.hoisted(() => ({
  usedTokens: 0,
  since: [] as Date[],
  lessons: [] as unknown[],
  examples: [] as unknown[],
  inserted: [] as Record<string, unknown>[],
}));

vi.mock('../src/modules/ai/repository.js', async (importOriginal) => {
  const actual = await importOriginal<typeof RepositoryModule>();
  return {
    ...actual,
    sumTokensSince: vi.fn(async (_db: unknown, since: Date) => {
      repo.since.push(since);
      return repo.usedTokens;
    }),
    insertInteraction: vi.fn(async (_db: unknown, row: Record<string, unknown>) => {
      repo.inserted.push(row);
    }),
    listEnabledLessons: vi.fn(async () => repo.lessons),
    listRatedExamples: vi.fn(async (_db: unknown, _taskKey: string, limit: number) =>
      repo.examples.slice(0, limit),
    ),
  };
});

const DEFAULT_SETTINGS: Record<string, unknown> = {
  'general.name': 'Acme',
  'ai.enabled': true,
  'ai.provider': 'inherit',
  'ai.provider_base_url': '',
  'ai.provider_credentials': '',
  'ai.speech_base_url': '',
  'ai.speech_credentials': '',
  'ai.models': {},
  'ai.features': ['vision', 'stt', 'tts', 'agent'],
  'ai.agent.allowed_task_types': [],
  'ai.agent.require_confirmation': true,
  'ai.sync_timeout_ms': 30_000,
  'ai.monthly_token_budget': 0,
  'ai.store_payloads': 'redacted',
  'ai.retention_days': 90,
  'ai.learning.auto_lessons': false,
  'ai.learning.few_shot_examples': 0,
};

function fakeContext(
  settings: Record<string, unknown> = {},
  permissions: string[] = [],
): RequestContext {
  const values = { ...DEFAULT_SETTINGS, ...settings };
  const granted = new Set(permissions);
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  return {
    locale: 'es',
    principal: { kind: 'user', id: 'user-1' },
    permissions: granted,
    can: (permission: string) => granted.has(permission),
    settings: { get: async (key: string) => values[key] },
    db: { read: {}, write: {} },
    log,
  } as unknown as RequestContext;
}

const OPENAI: Partial<MjolnirConfig> = {
  AI_ENABLED: true,
  AI_DRIVER: 'openai-compatible',
  AI_BASE_URL: 'https://llm.example.com/v1',
  AI_CHAT_MODEL: 'chat-model',
};

function engineFor(config: Partial<MjolnirConfig>, settings: Record<string, unknown> = {}) {
  const ctx = fakeContext(settings);
  return createAiEngine({ config: exampleConfig(config), context: () => ctx });
}

async function gateError(
  config: Partial<MjolnirConfig>,
  settings: Record<string, unknown>,
  capability: Parameters<ReturnType<typeof createAiEngine>['ensure']>[0],
): Promise<AppError> {
  const error = await engineFor(config, settings)
    .ensure(capability)
    .then(
      () => null,
      (err: unknown) => err,
    );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

beforeEach(() => {
  repo.usedTokens = 0;
  repo.since = [];
  repo.lessons = [];
  repo.examples = [];
  repo.inserted = [];
});

describe('ai gating', () => {
  it('refuses with ai_disabled when AI_ENABLED is off, before anything else', async () => {
    // Every later gate would fail too; the first one decides the answer.
    const error = await gateError(
      { AI_ENABLED: false, AI_DRIVER: 'none' },
      { 'ai.features': [], 'ai.monthly_token_budget': 1 },
      'vision',
    );
    expect(error).toMatchObject({ status: 403, code: 'ai_disabled' });
  });

  it('refuses with ai_disabled when the tenant switched ai.enabled off', async () => {
    const error = await gateError(OPENAI, { 'ai.enabled': false }, 'chat');
    expect(error).toMatchObject({ status: 403, code: 'ai_disabled' });
  });

  it('refuses a capability outside ai.features with ai_feature_disabled; chat is always on', async () => {
    const error = await gateError(
      { ...OPENAI, AI_DRIVER: 'none' },
      { 'ai.features': [] },
      'vision',
    );
    expect(error).toMatchObject({ status: 403, code: 'ai_feature_disabled', detail: 'vision' });
    await expect(engineFor(OPENAI, { 'ai.features': [] }).ensure('chat')).resolves.toBeTruthy();
  });

  it('refuses with ai_provider_not_configured before checking support', async () => {
    // `none` supports nothing, but "not configured" is the truth the panel must show.
    const none = await gateError({ ...OPENAI, AI_DRIVER: 'none' }, {}, 'chat');
    expect(none).toMatchObject({ status: 422, code: 'ai_provider_not_configured' });
    const noUrl = await gateError({ ...OPENAI, AI_BASE_URL: '' }, {}, 'chat');
    expect(noUrl).toMatchObject({ status: 422, code: 'ai_provider_not_configured' });
  });

  it('refuses a capability the driver lacks with ai_capability_unsupported', async () => {
    const error = await gateError(
      { AI_ENABLED: true, AI_DRIVER: 'anthropic', AI_API_KEY: 'sk-test-key', AI_CHAT_MODEL: 'c' },
      {},
      'stt',
    );
    expect(error).toMatchObject({ status: 422, code: 'ai_capability_unsupported', detail: 'stt' });
  });

  it('refuses with ai_budget_exceeded and a Retry-After once the month is spent', async () => {
    repo.usedTokens = 1_000;
    const error = await gateError(OPENAI, { 'ai.monthly_token_budget': 1_000 }, 'chat');
    expect(error).toMatchObject({ status: 429, code: 'ai_budget_exceeded' });
    const retryAfter = Number(error.headers?.['retry-after']);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(31 * 24 * 60 * 60);
  });

  it('passes every gate when enabled, configured, supported and within budget', async () => {
    repo.usedTokens = 999;
    const resolution = await engineFor(OPENAI, { 'ai.monthly_token_budget': 1_000 }).ensure(
      'agent',
    );
    expect(resolution.configured).toBe(true);
    expect(resolution.driver.name).toBe('openai-compatible');
  });
});

describe('ai budget', () => {
  it('counts the tokens spent since the first instant of the UTC month', async () => {
    repo.usedTokens = 1234;
    const budget = await engineFor(OPENAI, { 'ai.monthly_token_budget': 5000 }).budget();
    expect(budget).toMatchObject({ monthlyTokens: 5000, usedTokens: 1234 });
    expect(budget.since).toEqual(budgetWindowStart(new Date()));
    expect(repo.since[0]).toEqual(budget.since);
  });

  it('starts the window on the first day of the month in UTC', () => {
    expect(budgetWindowStart(new Date('2026-03-31T23:59:59-05:00'))).toEqual(
      new Date('2026-04-01T00:00:00Z'),
    );
    expect(budgetWindowStart(new Date('2026-12-15T12:00:00Z'))).toEqual(
      new Date('2026-12-01T00:00:00Z'),
    );
  });

  it('treats a budget of 0 as unlimited', async () => {
    repo.usedTokens = 10_000_000;
    await expect(
      engineFor(OPENAI, { 'ai.monthly_token_budget': 0 }).ensure('chat'),
    ).resolves.toBeTruthy();
  });

  it('records both token counts of a call, which is what the next budget sums', async () => {
    const engine = engineFor(OPENAI, { 'ai.store_payloads': 'full' });
    const outcome = await engine.call({
      capability: 'chat',
      kind: 'chat',
      request: { prompt: 'hi' },
      async invoke() {
        return {
          result: { text: 'hello' },
          usage: { inputTokens: 12.4, outputTokens: 7, durationMs: 5 },
          model: 'chat-model',
        };
      },
    });
    expect(outcome.usage).toEqual({ inputTokens: 12, outputTokens: 7, durationMs: 5 });
    expect(repo.inserted[0]).toMatchObject({
      status: 'succeeded',
      inputTokens: 12,
      outputTokens: 7,
      request: { prompt: 'hi' },
      response: { text: 'hello' },
      requestedBy: 'user-1',
    });
  });
});

describe('ai payload redaction', () => {
  const payload = {
    prompt: 'the secret plan',
    empty: '',
    bytes: 42,
    ok: true,
    none: null,
    messages: [{ role: 'user', content: 'hi' }],
  };

  it('stores nothing with none', () => {
    expect(redactPayload(payload, 'none')).toBeNull();
  });

  it('stores the summary unchanged with full', () => {
    expect(redactPayload(payload, 'full')).toEqual(payload);
    expect(redactPayload(undefined, 'full')).toBeNull();
  });

  it('keeps the shape but no text with redacted', () => {
    expect(redactPayload(payload, 'redacted')).toEqual({
      prompt: REDACTED,
      empty: '',
      bytes: 42,
      ok: true,
      none: null,
      messages: [{ role: REDACTED, content: REDACTED }],
    });
    expect(redactPayload(undefined, 'redacted')).toBeNull();
  });

  it('cuts off deep nesting with redacted', () => {
    let deep: unknown = { leaf: 7 };
    for (let i = 0; i < 12; i += 1) deep = { next: deep };
    expect(JSON.stringify(redactPayload(deep, 'redacted'))).not.toContain('leaf');
  });

  it('is what the engine writes to ai_interactions', async () => {
    const engine = engineFor(OPENAI, { 'ai.store_payloads': 'redacted' });
    await engine.call({
      capability: 'chat',
      kind: 'chat',
      request: { prompt: 'private words', bytes: 3 },
      async invoke() {
        return {
          result: { text: 'private answer' },
          usage: { inputTokens: 1, outputTokens: 1, durationMs: 1 },
          model: 'm',
        };
      },
    });
    expect(repo.inserted[0]).toMatchObject({
      request: { prompt: REDACTED, bytes: 3 },
      response: { text: REDACTED },
    });
  });
});

function lessonRow(id: string, instruction: string): AiLessonRow {
  return { id, instruction } as AiLessonRow;
}

function exampleRow(request: unknown, response: unknown): AiInteractionRow {
  return { request, response } as AiInteractionRow;
}

function aiSettings(overrides: Partial<AiSettings> = {}): AiSettings {
  return {
    enabled: true,
    provider: 'inherit',
    providerBaseUrl: undefined,
    providerCredentials: undefined,
    speechBaseUrl: undefined,
    speechCredentials: undefined,
    models: {},
    features: [],
    agentAllowedTaskTypes: [],
    agentRequireConfirmation: true,
    syncTimeoutMs: 30_000,
    monthlyTokenBudget: 0,
    storePayloads: 'redacted',
    retentionDays: 90,
    autoLessons: false,
    fewShotExamples: 0,
    ...overrides,
  };
}

describe('ai system prompt', () => {
  it('joins the base, organization, locale, lessons and examples in that order', async () => {
    repo.lessons = [
      lessonRow('l1', 'Always answer briefly.'),
      lessonRow('l2', 'Use metric units.'),
    ];
    repo.examples = [exampleRow({ prompt: 'q' }, 'a good answer')];
    const prompt = await buildSystemPrompt(fakeContext(), {
      base: 'BASE',
      taskKey: 'ai.agent_chat',
      settings: aiSettings({ fewShotExamples: 3 }),
    });
    expect(prompt).toBe(
      [
        'BASE',
        'You are working for the organization "Acme".',
        'Write your answers in the language with the BCP 47 tag "es".',
        'Lessons learned from earlier corrections; follow them:\n- Always answer briefly.\n- Use metric units.',
        'Examples of answers that were rated as good:\n\nRequest: {"prompt":"q"}\nGood answer: a good answer',
      ].join('\n\n'),
    );
  });

  it('omits the organization when general.name is blank, and the examples when set to 0', async () => {
    repo.examples = [exampleRow('q', 'a')];
    const prompt = await buildSystemPrompt(fakeContext({ 'general.name': '  ' }), {
      base: 'BASE',
      taskKey: 'x',
      settings: aiSettings({ fewShotExamples: 0 }),
    });
    expect(prompt).toBe('BASE\n\nWrite your answers in the language with the BCP 47 tag "es".');
  });

  it('keeps lessons within the character budget, newest first, and drops the rest', async () => {
    const long = 'x'.repeat(1_500);
    repo.lessons = [lessonRow('a', long), lessonRow('b', long), lessonRow('c', long)];
    const kept = await promptLessons(fakeContext(), 'k');
    expect(kept.map((lesson) => lesson.id)).toEqual(['a', 'b']);
    expect(
      kept.reduce((sum, lesson) => sum + lesson.instruction.length + 2, 0),
    ).toBeLessThanOrEqual(LESSON_CHARACTER_BUDGET);
    expect((await promptLessons(fakeContext(), 'k', 10)).length).toBe(0);
  });

  it('bounds the examples by count and by characters, skipping rows without payloads', async () => {
    repo.examples = [
      exampleRow(null, null),
      ...Array.from({ length: 15 }, (_, i) => exampleRow(`q${i}`, 'y'.repeat(590))),
    ];
    const prompt = await buildSystemPrompt(fakeContext(), {
      base: 'B',
      taskKey: 'k',
      settings: aiSettings({ fewShotExamples: 20 }),
    });
    const section = prompt.split('Examples of answers that were rated as good:\n\n')[1] ?? '';
    const blocks = section.split('\n\n');
    // At most 10 rows are read; the character budget stops the list before that.
    expect(blocks.length).toBeGreaterThan(0);
    expect(blocks.length).toBeLessThan(10);
    expect(section.length).toBeLessThanOrEqual(EXAMPLE_CHARACTER_BUDGET + blocks.length * 2);
    expect(section).not.toContain('Request: \n');
  });
});

function task(key: string, extra: Partial<TaskDefinition> = {}): TaskDefinition {
  return {
    key,
    queue: 'tasks',
    paramsSchema: Type.Object({}),
    permission: 'users.read',
    schedulable: true,
    sideEffects: false,
    description: key,
    run: async () => ({}),
    ...extra,
  } as TaskDefinition;
}

function registryOf(tasks: TaskDefinition[]): JobsRegistry {
  return {
    tasks: new Map(tasks.map((definition) => [definition.key, definition])),
  } as unknown as JobsRegistry;
}

describe('ai agent tool set', () => {
  const registry = registryOf([
    task('users.export'),
    task('audit.export', { permission: 'audit.read' }),
    task('inbox.export', { permission: 'inbox.read' }),
    task('crypto.rotate', { permission: 'users.read', requiresStepUp: true }),
    task('ai.agent_chat', { permission: 'ai.use' }),
  ]);

  it('is the registry ∩ the allow-list ∩ the caller permissions', () => {
    const ctx = fakeContext({}, ['users.read', 'audit.read', 'ai.use']);
    const keys = agentTaskKeys(
      ctx,
      registry,
      aiSettings({
        agentAllowedTaskTypes: ['users.export', 'audit.export', 'inbox.export', 'nope.missing'],
      }),
    );
    // inbox.export: allowed but not permitted; nope.missing: allowed but not registered.
    expect(keys).toEqual(['audit.export', 'users.export']);
  });

  it('never offers the agent itself or a step-up task, even when allowed', () => {
    const ctx = fakeContext({}, ['users.read', 'ai.use']);
    const keys = agentTaskKeys(
      ctx,
      registry,
      aiSettings({ agentAllowedTaskTypes: ['ai.agent_chat', 'crypto.rotate', 'users.export'] }),
    );
    expect(keys).toEqual(['users.export']);
  });

  it('is empty with an empty allow-list', () => {
    const ctx = fakeContext({}, ['users.read', 'audit.read']);
    expect(agentTaskKeys(ctx, registry, aiSettings())).toEqual([]);
  });
});
