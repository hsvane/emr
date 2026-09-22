/**
 * OpenAI-compatible driver contract tests (spec §11.7), offline via undici's `MockAgent` —
 * same injection pattern as packages/integrations/test/meta-connectors.test.ts.
 */
import { Type } from '@sinclair/typebox';
import { MockAgent, fetch as undiciFetch } from 'undici';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createOpenAiCompatibleDriver } from '../src/drivers/openai-compatible.js';
import { AiProviderError } from '../src/errors.js';
import type { AiFetch, AiHttpResponse } from '../src/fetch.js';

let mockAgent: MockAgent;
const mockAgentFetch: AiFetch = async (url, init) => {
  // `init.body` may be our own `FormData`, structurally identical to undici's but typed against a
  // separate `undici-types` package instance; the mismatch is a types-resolution artifact, not a
  // real incompatibility, so it's bridged with a cast here rather than widened in the shared type.
  const response = await undiciFetch(url, { ...init, dispatcher: mockAgent } as Parameters<typeof undiciFetch>[1]);
  return response as unknown as AiHttpResponse;
};

describe('OpenAI-compatible driver', () => {
  beforeEach(() => {
    mockAgent = new MockAgent();
    mockAgent.disableNetConnect();
  });

  afterEach(async () => {
    await mockAgent.close();
  });

  const baseConfig = {
    baseUrl: 'https://provider.example',
    apiKey: 'sk-test',
    chatModel: 'gpt-test',
    fetch: mockAgentFetch,
  };

  it('sends chat messages and parses usage', async () => {
    const pool = mockAgent.get('https://provider.example');
    pool
      .intercept({ method: 'POST', path: '/chat/completions' })
      .reply(200, {
        model: 'gpt-test',
        choices: [{ message: { content: 'Hello back' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      });

    const driver = createOpenAiCompatibleDriver(baseConfig);
    const result = await driver.chat?.({
      system: 'You are helpful.',
      messages: [{ role: 'user', content: 'Hi' }],
      signal: new AbortController().signal,
    });

    expect(result?.message.content).toBe('Hello back');
    expect(result?.usage).toMatchObject({ inputTokens: 10, outputTokens: 5 });
    expect(result?.model).toBe('gpt-test');
  });

  it('maps tool calls and parses JSON arguments', async () => {
    const pool = mockAgent.get('https://provider.example');
    pool
      .intercept({ method: 'POST', path: '/chat/completions' })
      .reply(200, {
        model: 'gpt-test',
        choices: [
          {
            message: {
              content: '',
              tool_calls: [
                { id: 'call-1', function: { name: 'lookup', arguments: '{"id":42}' } },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      });

    const driver = createOpenAiCompatibleDriver(baseConfig);
    const result = await driver.chat?.({
      system: 'sys',
      messages: [{ role: 'user', content: 'call the tool' }],
      tools: [{ name: 'lookup', description: 'look something up', schema: Type.Object({ id: Type.Number() }) }],
      signal: new AbortController().signal,
    });

    expect(result?.toolCalls).toEqual([{ id: 'call-1', name: 'lookup', arguments: { id: 42 } }]);
  });

  it('throws AiProviderError on a non-2xx response', async () => {
    const pool = mockAgent.get('https://provider.example');
    pool
      .intercept({ method: 'POST', path: '/chat/completions' })
      .reply(500, { error: 'boom' });

    const driver = createOpenAiCompatibleDriver(baseConfig);
    await expect(
      driver.chat?.({ system: 'sys', messages: [], signal: new AbortController().signal }),
    ).rejects.toBeInstanceOf(AiProviderError);
  });

  it('analyzes an image and parses structured output', async () => {
    const pool = mockAgent.get('https://provider.example');
    pool
      .intercept({ method: 'POST', path: '/chat/completions' })
      .reply(200, {
        model: 'gpt-test',
        choices: [{ message: { content: '{"label":"cat"}' } }],
        usage: { prompt_tokens: 20, completion_tokens: 3 },
      });

    const driver = createOpenAiCompatibleDriver(baseConfig);
    const result = await driver.analyzeImage?.({
      image: Buffer.from('fake-image'),
      mimeType: 'image/png',
      prompt: 'What is this?',
      outputSchema: Type.Object({ label: Type.String() }),
      signal: new AbortController().signal,
    });

    expect(result?.data).toEqual({ label: 'cat' });
  });

  it('transcribes audio via multipart upload', async () => {
    const pool = mockAgent.get('https://provider.example');
    pool
      .intercept({ method: 'POST', path: '/audio/transcriptions' })
      .reply(200, {
        text: 'hello world',
        language: 'en',
        duration: 1.5,
        segments: [{ start: 0, end: 1.5, text: 'hello world' }],
      });

    const driver = createOpenAiCompatibleDriver(baseConfig);
    const result = await driver.transcribe?.({
      audio: Buffer.from('fake-audio'),
      mimeType: 'audio/wav',
      signal: new AbortController().signal,
    });

    expect(result?.text).toBe('hello world');
    expect(result?.segments).toEqual([{ start: 0, end: 1.5, text: 'hello world' }]);
  });

  it('synthesizes speech and returns binary audio', async () => {
    const pool = mockAgent.get('https://provider.example');
    pool
      .intercept({ method: 'POST', path: '/audio/speech' })
      .reply(200, Buffer.from('fake-mp3-bytes'), { headers: { 'content-type': 'audio/mpeg' } });

    const driver = createOpenAiCompatibleDriver(baseConfig);
    const result = await driver.synthesize?.({
      text: 'Hello there',
      locale: 'en',
      format: 'mp3',
      signal: new AbortController().signal,
    });

    expect(result?.mimeType).toBe('audio/mpeg');
    expect(result?.audio.toString()).toBe('fake-mp3-bytes');
  });

  it('routes speech requests to speechBaseUrl when set', async () => {
    const pool = mockAgent.get('https://speech.example');
    pool
      .intercept({ method: 'POST', path: '/audio/speech' })
      .reply(200, Buffer.from('bytes'), { headers: { 'content-type': 'audio/mpeg' } });

    const driver = createOpenAiCompatibleDriver({ ...baseConfig, speechBaseUrl: 'https://speech.example' });
    const result = await driver.synthesize?.({
      text: 'Hi',
      locale: 'en',
      format: 'mp3',
      signal: new AbortController().signal,
    });

    expect(result?.audio.toString()).toBe('bytes');
  });
});
