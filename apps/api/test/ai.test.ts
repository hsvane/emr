/**
 * AI integration (spec §11.7, plan Stage 12): the real routes, runner, engine and
 * `openai-compatible` driver against a local mock provider on 127.0.0.1. The mock records every
 * request it receives, so the prompts the tenant's lessons shape — and the identifiers that must
 * never reach a provider — are asserted on the wire, not on internals.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { aiInteractions } from '@mjolnir/db/schema/tenant';

import { testServer } from './helpers.js';
import { startTestApp, type TestApp } from './support/app.js';
import { type Agent, asOwner, call } from './support/auth.js';
import { multipartBody, PNG_1X1 } from './support/multipart.js';
import { PERF_DEFAULTS, perf } from '../src/lib/perf.js';

// --- mock provider -----------------------------------------------------------------------------

interface MockRequest {
  path: string;
  raw: string;
  body: {
    model?: string;
    messages?: Array<{ role: string; content: unknown; tool_calls?: unknown }>;
    tools?: Array<{ function: { name: string } }>;
  };
}

interface MockReply {
  delayMs?: number;
  body: unknown;
}

interface MockToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

function chatReply(
  content: string,
  toolCalls: MockToolCall[] = [],
  usage = { prompt_tokens: 10, completion_tokens: 5 },
): MockReply {
  return {
    body: {
      model: 'mock-chat',
      choices: [
        {
          message: {
            role: 'assistant',
            content,
            ...(toolCalls.length > 0
              ? {
                  tool_calls: toolCalls.map((call, index) => ({
                    id: `call_${index}`,
                    type: 'function',
                    function: { name: call.name, arguments: JSON.stringify(call.arguments) },
                  })),
                }
              : {}),
          },
        },
      ],
      usage,
    },
  };
}

interface MockProvider {
  server: Server;
  url: string;
  requests: MockRequest[];
  replies: MockReply[];
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

async function startMockProvider(): Promise<MockProvider> {
  const mock = { requests: [] as MockRequest[], replies: [] as MockReply[] };
  const server = createServer((req, res) => {
    void (async () => {
      const raw = await readBody(req);
      let body: MockRequest['body'] = {};
      try {
        body = JSON.parse(raw) as MockRequest['body'];
      } catch {
        // Multipart (transcriptions): only the raw text is kept.
      }
      mock.requests.push({ path: req.url ?? '', raw, body });
      const reply = mock.replies.shift() ?? chatReply('ok');
      if (reply.delayMs) await new Promise((done) => setTimeout(done, reply.delayMs));
      if (res.destroyed) return;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply.body));
    })();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${port}`, ...mock };
}

function systemPrompt(request: MockRequest | undefined): string {
  const first = request?.body.messages?.[0];
  expect(first?.role).toBe('system');
  return String(first?.content ?? '');
}

// --- the suite ---------------------------------------------------------------------------------

interface AgentResult {
  status: 'completed' | 'needs_confirmation';
  conversationId: string;
  message: string;
  pendingToolCalls: Array<{ id: string; taskKey: string; arguments: Record<string, unknown> }>;
  executedToolCalls: Array<{
    id: string;
    taskKey: string;
    taskId: string | null;
    errorCode: string | null;
  }>;
}

interface SyncOutcome {
  mode: 'sync';
  result: AgentResult;
  interactionId: string;
}

describe('ai (mock provider)', () => {
  let mock: MockProvider;
  let t: TestApp;
  let owner: Agent;
  let acme: Agent;
  let ownerId: string;
  /** Every id the API handed out during the suite; none may ever reach the provider. */
  const issuedIds = new Set<string>();

  async function setSetting(key: string, value: unknown, agent: Agent = owner): Promise<void> {
    const res = await call(t, agent, {
      method: 'PUT',
      url: `/v1/settings/${key}`,
      payload: { value },
    });
    expect(res.statusCode, res.body).toBe(200);
  }

  async function agentRun(
    content: string,
    extra: Record<string, unknown> = {},
    mode: 'sync' | 'async' = 'sync',
  ) {
    return call(t, owner, {
      method: 'POST',
      url: '/v1/ai/run',
      payload: {
        taskKey: 'ai.agent_chat',
        mode,
        params: { messages: [{ role: 'user', content }], ...extra },
      },
    });
  }

  async function agentSync(content: string, extra: Record<string, unknown> = {}) {
    const res = await agentRun(content, extra);
    expect(res.statusCode, res.body).toBe(200);
    const outcome = res.json() as SyncOutcome;
    issuedIds.add(outcome.interactionId);
    issuedIds.add(outcome.result.conversationId);
    for (const executed of outcome.result.executedToolCalls) {
      if (executed.taskId) issuedIds.add(executed.taskId);
    }
    return outcome;
  }

  beforeAll(async () => {
    mock = await startMockProvider();
    t = await startTestApp({
      // Multi mode with a second tenant: budgets and ids are per tenant (hard rule 16).
      config: {
        TENANCY_MODE: 'multi',
        TENANCY_RESOLUTION: 'path',
        AI_ENABLED: true,
        AI_DRIVER: 'openai-compatible',
        AI_BASE_URL: mock.url,
        AI_ALLOW_HOSTS: '127.0.0.1',
        AI_CHAT_MODEL: 'mock-chat',
      },
      tenants: [{ slug: 'acme' }],
    });
    owner = await asOwner(t, 'admin');
    acme = await asOwner(t, 'acme');
    const me = await call(t, owner, { url: '/auth/me' });
    ownerId = (me.json() as { user: { id: string } }).user.id;

    for (const agent of [owner, acme]) {
      await setSetting('ai.enabled', true, agent);
      await setSetting('ai.features', ['agent', 'vision'], agent);
      await setSetting('ai.agent.allowed_task_types', ['users.export'], agent);
    }
  }, 120_000);

  afterAll(async () => {
    await t?.close();
    await new Promise<void>((done) => (mock ? mock.server.close(() => done()) : done()));
  });

  afterEach(() => {
    mock.replies.length = 0;
  });

  it('runs a synchronous agent turn against the configured model', async () => {
    mock.replies.push(chatReply('Hello from the mock'));
    const outcome = await agentSync('Say hello');
    expect(outcome.result).toMatchObject({ status: 'completed', message: 'Hello from the mock' });

    const request = mock.requests.at(-1);
    expect(request?.path).toBe('/chat/completions');
    expect(request?.body.model).toBe('mock-chat');
    expect(request?.body.messages?.at(-1)).toMatchObject({ role: 'user', content: 'Say hello' });
    // Only the allow-listed task type is offered as a tool.
    expect(request?.body.tools?.map((tool) => tool.function.name)).toEqual(['users__export']);

    const interaction = await call(t, owner, {
      url: `/v1/ai/interactions/${outcome.interactionId}`,
    });
    expect(interaction.statusCode).toBe(200);
    expect(interaction.json()).toMatchObject({
      kind: 'agent',
      taskKey: 'ai.agent_chat',
      status: 'succeeded',
      inputTokens: 10,
      outputTokens: 5,
      requestedBy: ownerId,
    });
  });

  it('runs asynchronously and links the task to its interaction', async () => {
    mock.replies.push(chatReply('Queued answer'));
    const res = await agentRun('Answer later', {}, 'async');
    expect(res.statusCode, res.body).toBe(202);
    const { taskId } = res.json() as { mode: 'async'; taskId: string };
    issuedIds.add(taskId);

    // The memory queue ran the task inline.
    const task = await call(t, owner, { url: `/v1/tasks/${taskId}` });
    expect(task.statusCode).toBe(200);
    expect(task.json()).toMatchObject({
      id: taskId,
      taskKey: 'ai.agent_chat',
      status: 'succeeded',
    });

    const list = await call(t, owner, { url: '/v1/ai/interactions?kind=agent' });
    const items = (list.json() as { items: Array<{ id: string; taskId: string | null }> }).items;
    const linked = items.filter((item) => item.taskId === taskId);
    expect(linked).toHaveLength(1);
    issuedIds.add(linked[0]?.id ?? '');
  });

  it('analyses an image in sync and async mode with the same task_id in Tasks and Interactions', async () => {
    const form = multipartBody([
      { name: 'file', value: PNG_1X1, filename: 'pixel.png', contentType: 'image/png' },
    ]);
    const upload = await call(t, owner, { method: 'POST', url: '/v1/files', ...form });
    expect(upload.statusCode, upload.body).toBe(201);
    const fileId = (upload.json() as { id: string }).id;
    issuedIds.add(fileId);
    const run = (mode: 'sync' | 'async') =>
      call(t, owner, {
        method: 'POST',
        url: '/v1/ai/run',
        payload: { taskKey: 'ai.analyze_image', mode, params: { fileId, prompt: 'What is this?' } },
      });

    mock.replies.push(chatReply('A single blue pixel.'));
    const sync = await run('sync');
    expect(sync.statusCode, sync.body).toBe(200);
    const syncBody = sync.json() as {
      result: { text: string };
      interactionId: string;
      usage: { inputTokens: number; outputTokens: number; durationMs: number };
    };
    expect(syncBody.result.text).toBe('A single blue pixel.');
    expect(syncBody.usage).toMatchObject({ inputTokens: 10, outputTokens: 5 });
    issuedIds.add(syncBody.interactionId);
    // The image travels as a data URL, never as the file id.
    const request = mock.requests.at(-1);
    expect(request?.raw).toContain('data:image/png;base64,');

    mock.replies.push(chatReply('Still a pixel.'));
    const async = await run('async');
    expect(async.statusCode, async.body).toBe(202);
    const { taskId } = async.json() as { taskId: string };
    issuedIds.add(taskId);
    const task = await call(t, owner, { url: `/v1/tasks/${taskId}` });
    expect(task.json()).toMatchObject({ taskKey: 'ai.analyze_image', status: 'succeeded' });
    const list = await call(t, owner, { url: '/v1/ai/interactions?kind=vision' });
    const items = (list.json() as { items: Array<{ id: string; taskId: string | null }> }).items;
    expect(items.filter((item) => item.taskId === taskId)).toHaveLength(1);
  });

  it('asks for confirmation and then executes the tool call with origin = agent', async () => {
    const exportCall = { name: 'users__export', arguments: { status: 'active' } };
    mock.replies.push(chatReply('I will export the active users.', [exportCall]));
    const first = await agentSync('Export the active users');
    expect(first.result.status).toBe('needs_confirmation');
    expect(first.result.executedToolCalls).toEqual([]);
    expect(first.result.pendingToolCalls).toHaveLength(1);
    const pending = first.result.pendingToolCalls[0];
    expect(pending).toMatchObject({ taskKey: 'users.export', arguments: { status: 'active' } });

    // The panel resends the transcript with the confirmed id; the model proposes the same call.
    mock.replies.push(chatReply('I will export the active users.', [exportCall]));
    mock.replies.push(chatReply('The export is running.'));
    const second = await agentSync('Export the active users', {
      conversationId: first.result.conversationId,
      confirmedToolCallIds: [pending?.id],
    });
    expect(second.result.status).toBe('completed');
    expect(second.result.message).toBe('The export is running.');
    expect(second.result.executedToolCalls).toHaveLength(1);
    const executed = second.result.executedToolCalls[0];
    expect(executed).toMatchObject({ id: pending?.id, taskKey: 'users.export', errorCode: null });

    const task = await call(t, owner, { url: `/v1/tasks/${executed?.taskId}` });
    expect(task.statusCode).toBe(200);
    expect(task.json()).toMatchObject({ taskKey: 'users.export', origin: 'agent' });

    // The tool answer the model saw says the call was queued, without the task's id.
    const toolTurn = mock.requests
      .at(-1)
      ?.body.messages?.find((message) => message.role === 'tool');
    expect(JSON.parse(String(toolTurn?.content))).toEqual({ status: 'queued' });
  });

  it('refuses a task type outside the allow-list even when the model requests it', async () => {
    const forbidden = { name: 'ai__learning__export', arguments: {} };
    mock.replies.push(chatReply('Exporting the learning data.', [forbidden]));
    mock.replies.push(chatReply('Exporting the learning data.', [forbidden]));
    const outcome = await agentSync('Export the AI learning data');
    expect(outcome.result.status).toBe('completed');
    expect(outcome.result.executedToolCalls).toEqual([
      expect.objectContaining({
        taskKey: 'ai__learning__export',
        taskId: null,
        errorCode: 'unknown_task_type',
      }),
    ]);

    // The first refusal went back to the model once, as a tool answer.
    const correction = mock.requests.at(-1)?.body.messages?.find((m) => m.role === 'tool');
    expect(JSON.parse(String(correction?.content))).toMatchObject({ error: 'unknown_task_type' });

    const tasks = await call(t, owner, { url: '/v1/tasks' });
    const keys = (tasks.json() as { items: Array<{ taskKey: string }> }).items.map(
      (i) => i.taskKey,
    );
    expect(keys).not.toContain('ai.learning.export');
  });

  it('turns a down-vote correction into a disabled lesson that enters the prompt once enabled', async () => {
    await setSetting('ai.learning.auto_lessons', true);
    const instruction = 'Always greet the user by saying Ahoy first.';

    mock.replies.push(chatReply('Hello.'));
    const answered = await agentSync('Greet me');
    const feedback = await call(t, owner, {
      method: 'POST',
      url: `/v1/ai/interactions/${answered.interactionId}/feedback`,
      payload: { rating: 'down', correction: instruction, comment: 'too plain' },
    });
    expect(feedback.statusCode, feedback.body).toBe(200);

    const proposed = await call(t, owner, { url: '/v1/ai/lessons?enabled=false' });
    const lesson = (
      proposed.json() as {
        items: Array<{ id: string; instruction: string; enabled: boolean; taskKey: string | null }>;
      }
    ).items.find((item) => item.instruction === instruction);
    expect(lesson).toMatchObject({ enabled: false, taskKey: 'ai.agent_chat', trigger: 'feedback' });
    issuedIds.add(lesson?.id ?? '');

    // Disabled: the next prompt does not carry it.
    mock.replies.push(chatReply('Hello again.'));
    await agentSync('Greet me again');
    expect(systemPrompt(mock.requests.at(-1))).not.toContain(instruction);

    const enabled = await call(t, owner, {
      method: 'PUT',
      url: `/v1/ai/lessons/${lesson?.id}`,
      payload: { enabled: true },
    });
    expect(enabled.statusCode, enabled.body).toBe(200);

    mock.replies.push(chatReply('Ahoy!'));
    await agentSync('Greet me once more');
    expect(systemPrompt(mock.requests.at(-1))).toContain(instruction);

    await setSetting('ai.learning.auto_lessons', false);
  });

  it('maps a synchronous call past ai.sync_timeout_ms to 504', async () => {
    await setSetting('ai.sync_timeout_ms', 1000);
    try {
      mock.replies.push({ ...chatReply('too late'), delayMs: 1_500 });
      const res = await agentRun('Take your time');
      expect(res.statusCode, res.body).toBe(504);
      expect(res.json()).toMatchObject({ code: 'ai_timeout' });

      const list = await call(t, owner, { url: '/v1/ai/interactions?status=timeout' });
      expect((list.json() as { items: unknown[] }).items.length).toBeGreaterThanOrEqual(1);
    } finally {
      await setSetting('ai.sync_timeout_ms', 30_000);
    }
  });

  it('writes ai.slow and ai.high_tokens to the performance stream when thresholds are lowered', async () => {
    perf.setThresholds({ ai_slow_ms: 0, ai_max_tokens: 1 });
    try {
      const before = t.logs.lines.length;
      mock.replies.push(
        chatReply('A slow and wordy answer', [], { prompt_tokens: 40, completion_tokens: 20 }),
      );
      await agentSync('Be slow');
      const events = t.logs.lines.slice(before).map((line) => (line as { event?: string }).event);
      expect(events).toContain('ai.slow');
      expect(events).toContain('ai.high_tokens');
      const tokens = t.logs.lines
        .slice(before)
        .find((line) => (line as { event?: string }).event === 'ai.high_tokens');
      expect(tokens).toMatchObject({ tokens: 60 });
      // The performance stream never carries prompt contents (§17.5).
      expect(JSON.stringify(tokens)).not.toContain('Be slow');
    } finally {
      perf.setThresholds(PERF_DEFAULTS);
    }
  });

  it('deletes interactions past ai.retention_days with ai.history_cleanup', async () => {
    mock.replies.push(chatReply('old'));
    const old = await agentSync('An old question');
    mock.replies.push(chatReply('recent'));
    const recent = await agentSync('A recent question');

    const tenant = await t.data.tenants.resolve({ slug: 'admin' });
    if (!tenant) throw new Error('admin tenant not found');
    const db = await t.data.tenants.routerFor(tenant);
    await db.write
      .update(aiInteractions)
      .set({ createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) })
      .where(eq(aiInteractions.id, old.interactionId));
    await setSetting('ai.retention_days', 1);

    const run = await call(t, owner, { method: 'POST', url: '/v1/crons/ai.history_cleanup/run' });
    expect(run.statusCode, run.body).toBe(202);
    const { id: runId } = run.json() as { id: string };
    const runs = await call(t, owner, { url: '/v1/crons/ai.history_cleanup/runs' });
    const mine = (runs.json() as { items: Array<{ id: string; status: string }> }).items.find(
      (item) => item.id === runId,
    );
    expect(mine?.status).toBe('succeeded');

    expect(
      (await call(t, owner, { url: `/v1/ai/interactions/${old.interactionId}` })).statusCode,
    ).toBe(404);
    expect(
      (await call(t, owner, { url: `/v1/ai/interactions/${recent.interactionId}` })).statusCode,
    ).toBe(200);
    await setSetting('ai.retention_days', 90);
  });

  it('answers 429 once the monthly budget is spent, without affecting another tenant', async () => {
    // Earlier tests already spent more than one token this month.
    await setSetting('ai.monthly_token_budget', 1);
    try {
      const spent = await agentRun('Anything else?');
      expect(spent.statusCode, spent.body).toBe(429);
      expect(spent.json()).toMatchObject({ code: 'ai_budget_exceeded' });
      expect(spent.headers['retry-after']).toBeDefined();

      mock.replies.push(chatReply('acme is fine'));
      const other = await call(t, acme, {
        method: 'POST',
        url: '/v1/ai/run',
        payload: {
          taskKey: 'ai.agent_chat',
          params: { messages: [{ role: 'user', content: 'Hi' }] },
        },
      });
      expect(other.statusCode, other.body).toBe(200);
      issuedIds.add((other.json() as SyncOutcome).interactionId);
    } finally {
      await setSetting('ai.monthly_token_budget', 0);
    }
  });

  it('never sends tenant, user or entity identifiers to the provider', () => {
    const forbidden = [t.tenantIds.admin, t.tenantIds.acme, ownerId, ...issuedIds].filter(
      (id): id is string => typeof id === 'string' && id.length > 0,
    );
    expect(forbidden.length).toBeGreaterThan(5);
    expect(mock.requests.length).toBeGreaterThan(5);
    for (const request of mock.requests) {
      for (const id of forbidden) expect(request.raw).not.toContain(id);
    }
  });
});

describe('ai disabled', () => {
  it('mounts no /v1/ai routes when AI_ENABLED=false', async () => {
    const server = await testServer({ AI_ENABLED: false });
    try {
      const res = await server.app.inject({ method: 'GET', url: '/v1/ai/interactions' });
      expect(res.statusCode).toBe(404);
      const routes = server.app.printRoutes({ commonPrefix: false });
      expect(routes).not.toContain('/v1/ai/');
    } finally {
      await server.close();
    }
  });
});
