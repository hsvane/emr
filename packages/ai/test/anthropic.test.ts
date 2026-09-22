/**
 * Anthropic driver contract tests (spec §11.7), offline via undici's `MockAgent`.
 */
import { Type } from '@sinclair/typebox';
import { MockAgent, fetch as undiciFetch } from 'undici';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createAnthropicDriver } from '../src/drivers/anthropic.js';
import { AiProviderError } from '../src/errors.js';
import type { AiFetch, AiHttpResponse } from '../src/fetch.js';

let mockAgent: MockAgent;
const mockAgentFetch: AiFetch = async (url, init) => {
  const response = await undiciFetch(url, { ...init, dispatcher: mockAgent } as Parameters<typeof undiciFetch>[1]);
  return response as unknown as AiHttpResponse;
};

describe('Anthropic driver', () => {
  beforeEach(() => {
    mockAgent = new MockAgent();
    mockAgent.disableNetConnect();
  });

  afterEach(async () => {
    await mockAgent.close();
  });

  const baseConfig = {
    apiKey: 'sk-ant-test',
    chatModel: 'claude-test',
    fetch: mockAgentFetch,
  };

  it('sends chat messages and parses usage', async () => {
    const pool = mockAgent.get('https://api.anthropic.com');
    pool
      .intercept({ method: 'POST', path: '/v1/messages' })
      .reply(200, {
        model: 'claude-test',
        content: [{ type: 'text', text: 'Hello back' }],
        usage: { input_tokens: 12, output_tokens: 4 },
      });

    const driver = createAnthropicDriver(baseConfig);
    const result = await driver.chat?.({
      system: 'You are helpful.',
      messages: [{ role: 'user', content: 'Hi' }],
      signal: new AbortController().signal,
    });

    expect(result?.message.content).toBe('Hello back');
    expect(result?.usage).toMatchObject({ inputTokens: 12, outputTokens: 4 });
  });

  it('maps tool_use content blocks to tool calls', async () => {
    const pool = mockAgent.get('https://api.anthropic.com');
    pool
      .intercept({ method: 'POST', path: '/v1/messages' })
      .reply(200, {
        model: 'claude-test',
        content: [{ type: 'tool_use', id: 'call-1', name: 'lookup', input: { id: 42 } }],
        usage: { input_tokens: 1, output_tokens: 1 },
      });

    const driver = createAnthropicDriver(baseConfig);
    const result = await driver.chat?.({
      system: 'sys',
      messages: [{ role: 'user', content: 'call the tool' }],
      tools: [{ name: 'lookup', description: 'look something up', schema: Type.Object({ id: Type.Number() }) }],
      signal: new AbortController().signal,
    });

    expect(result?.toolCalls).toEqual([{ id: 'call-1', name: 'lookup', arguments: { id: 42 } }]);
  });

  it('throws AiProviderError on a non-2xx response', async () => {
    const pool = mockAgent.get('https://api.anthropic.com');
    pool.intercept({ method: 'POST', path: '/v1/messages' }).reply(401, { error: 'unauthorized' });

    const driver = createAnthropicDriver(baseConfig);
    await expect(
      driver.chat?.({ system: 'sys', messages: [], signal: new AbortController().signal }),
    ).rejects.toBeInstanceOf(AiProviderError);
  });

  it('analyzes an image with a best-effort JSON parse of the response', async () => {
    const pool = mockAgent.get('https://api.anthropic.com');
    pool
      .intercept({ method: 'POST', path: '/v1/messages' })
      .reply(200, {
        model: 'claude-test',
        content: [{ type: 'text', text: '{"label":"dog"}' }],
        usage: { input_tokens: 30, output_tokens: 6 },
      });

    const driver = createAnthropicDriver(baseConfig);
    const result = await driver.analyzeImage?.({
      image: Buffer.from('fake-image'),
      mimeType: 'image/png',
      prompt: 'What is this?',
      outputSchema: Type.Object({ label: Type.String() }),
      signal: new AbortController().signal,
    });

    expect(result?.data).toEqual({ label: 'dog' });
  });

  it('defaults the base URL to api.anthropic.com', async () => {
    const pool = mockAgent.get('https://api.anthropic.com');
    pool
      .intercept({ method: 'POST', path: '/v1/messages' })
      .reply(200, {
        model: 'claude-test',
        content: [{ type: 'text', text: 'ok' }],
        usage: { input_tokens: 1, output_tokens: 1 },
      });

    const driver = createAnthropicDriver(baseConfig);
    const result = await driver.chat?.({
      system: 'sys',
      messages: [{ role: 'user', content: 'hi' }],
      signal: new AbortController().signal,
    });

    expect(result?.message.content).toBe('ok');
  });
});
