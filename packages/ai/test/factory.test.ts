import { MockAgent, fetch as undiciFetch } from 'undici';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createAiDriver, createAiProviders } from '../src/factory.js';
import type { AiFetch, AiHttpResponse } from '../src/fetch.js';

const unusedFetch: AiFetch = async (): Promise<AiHttpResponse> => {
  throw new Error('fetch should not be called for this test');
};

describe('createAiDriver', () => {
  it('returns the none driver with every capability unsupported', () => {
    const driver = createAiDriver({ driver: 'none', fetch: unusedFetch });
    expect(driver.name).toBe('none');
    expect(driver.supports).toEqual({
      chat: false,
      vision: false,
      stt: false,
      tts: false,
      tools: false,
    });
    expect(driver.chat).toBeUndefined();
  });

  it('returns an openai-compatible driver with chat, vision, stt and tts supported', () => {
    const driver = createAiDriver({
      driver: 'openai-compatible',
      baseUrl: 'https://provider.example',
      chatModel: 'gpt-test',
      fetch: unusedFetch,
    });
    expect(driver.name).toBe('openai-compatible');
    expect(driver.supports).toEqual({
      chat: true,
      vision: true,
      stt: true,
      tts: true,
      tools: true,
    });
  });

  it('returns an anthropic driver with chat and vision but not stt/tts', () => {
    const driver = createAiDriver({
      driver: 'anthropic',
      apiKey: 'sk-ant-test',
      chatModel: 'claude-test',
      fetch: unusedFetch,
    });
    expect(driver.name).toBe('anthropic');
    expect(driver.supports).toEqual({
      chat: true,
      vision: true,
      stt: false,
      tts: false,
      tools: true,
    });
  });
});

describe('createAiProviders', () => {
  let mockAgent: MockAgent;
  const mockAgentFetch: AiFetch = async (url, init) => {
    const response = await undiciFetch(url, { ...init, dispatcher: mockAgent } as Parameters<
      typeof undiciFetch
    >[1]);
    return response as unknown as AiHttpResponse;
  };

  beforeEach(() => {
    mockAgent = new MockAgent();
    mockAgent.disableNetConnect();
  });

  afterEach(async () => {
    await mockAgent.close();
  });

  const platformConfig = {
    driver: 'openai-compatible' as const,
    baseUrl: 'https://platform.example',
    apiKey: 'platform-key',
    chatModel: 'platform-model',
  };

  it('resolves ai.provider = inherit to the platform driver and settings', async () => {
    const driver = createAiProviders(platformConfig, { provider: 'inherit' }, mockAgentFetch);
    expect(driver.name).toBe('openai-compatible');

    const pool = mockAgent.get('https://platform.example');
    pool.intercept({ method: 'POST', path: '/chat/completions' }).reply(200, {
      model: 'platform-model',
      choices: [{ message: { content: 'ok' } }],
      usage: {},
    });

    const result = await driver.chat?.({
      system: 'sys',
      messages: [],
      signal: new AbortController().signal,
    });
    expect(result?.model).toBe('platform-model');
  });

  it('lets a tenant override the provider entirely', () => {
    const driver = createAiProviders(platformConfig, { provider: 'none' }, unusedFetch);
    expect(driver.name).toBe('none');
  });

  it('prefers tenant base URL, credentials and models over the platform ones, field by field', async () => {
    const driver = createAiProviders(
      platformConfig,
      {
        provider: 'inherit',
        providerBaseUrl: 'https://tenant.example',
        models: { chat: 'tenant-model' },
      },
      mockAgentFetch,
    );

    const pool = mockAgent.get('https://tenant.example');
    pool.intercept({ method: 'POST', path: '/chat/completions' }).reply(200, (opts) => {
      const body = JSON.parse(opts.body as string) as { model: string };
      expect(body.model).toBe('tenant-model');
      return { model: 'tenant-model', choices: [{ message: { content: 'ok' } }], usage: {} };
    });

    const result = await driver.chat?.({
      system: 'sys',
      messages: [],
      signal: new AbortController().signal,
    });
    expect(result?.model).toBe('tenant-model');
  });
});
