import { describe, expect, it } from 'vitest';

import { createAiDriver } from '../src/factory.js';
import type { AiFetch, AiHttpResponse } from '../src/fetch.js';

const unusedFetch: AiFetch = async (): Promise<AiHttpResponse> => {
  throw new Error('fetch should not be called for this test');
};

describe('createAiDriver', () => {
  it('returns the none driver with every capability unsupported', () => {
    const driver = createAiDriver({ driver: 'none', fetch: unusedFetch });
    expect(driver.name).toBe('none');
    expect(driver.supports).toEqual({ chat: false, vision: false, stt: false, tts: false, tools: false });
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
    expect(driver.supports).toEqual({ chat: true, vision: true, stt: true, tts: true, tools: true });
  });

  it('returns an anthropic driver with chat and vision but not stt/tts', () => {
    const driver = createAiDriver({
      driver: 'anthropic',
      apiKey: 'sk-ant-test',
      chatModel: 'claude-test',
      fetch: unusedFetch,
    });
    expect(driver.name).toBe('anthropic');
    expect(driver.supports).toEqual({ chat: true, vision: true, stt: false, tts: false, tools: true });
  });
});
