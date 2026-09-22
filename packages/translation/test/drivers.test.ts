/**
 * Driver contract tests (spec §15.4), offline via undici's `MockAgent` — the same injection
 * pattern as packages/ai/test/openai-compatible.test.ts. Every request body is captured so the
 * tests can assert it carries only the text and the locales.
 */
import { MockAgent, fetch as undiciFetch } from 'undici';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { AiHttpResponse, ChatInput } from '@mjolnir/ai';

import {
  createDeepLProvider,
  createLibreTranslateProvider,
  createLlmProvider,
  createTranslationProvider,
  createTranslator,
  TranslationError,
  type TranslationFetch,
} from '../src/index.js';

let mockAgent: MockAgent;
const bodies: unknown[] = [];
const mockFetch: TranslationFetch = async (url, init) => {
  if (typeof init.body === 'string') bodies.push(JSON.parse(init.body));
  const response = await undiciFetch(url, { ...init, dispatcher: mockAgent } as Parameters<
    typeof undiciFetch
  >[1]);
  return response as unknown as AiHttpResponse;
};

beforeEach(() => {
  mockAgent = new MockAgent();
  mockAgent.disableNetConnect();
  bodies.length = 0;
});

afterEach(async () => {
  await mockAgent.close();
});

describe('libretranslate driver', () => {
  const provider = () =>
    createLibreTranslateProvider({
      url: 'https://lt.example/',
      apiKey: 'lt-key',
      fetch: mockFetch,
    });

  it('posts the text and locales and parses the translation', async () => {
    mockAgent
      .get('https://lt.example')
      .intercept({ method: 'POST', path: '/translate' })
      .reply(200, { translatedText: 'Hello, I need help', detectedLanguage: { language: 'es' } });
    const result = await provider().translate({
      text: 'Hola, necesito ayuda',
      sourceLocale: 'es',
      targetLocale: 'en',
      format: 'text',
    });
    expect(result).toEqual({ text: 'Hello, I need help', detectedSourceLocale: 'es' });
    expect(bodies[0]).toEqual({
      q: 'Hola, necesito ayuda',
      source: 'es',
      target: 'en',
      format: 'text',
      api_key: 'lt-key',
    });
  });

  it('maps an error status without leaking the response body', async () => {
    mockAgent
      .get('https://lt.example')
      .intercept({ method: 'POST', path: '/translate' })
      .reply(500, { error: 'Hola, necesito ayuda could not be translated' });
    const failure = await provider()
      .translate({
        text: 'Hola, necesito ayuda',
        sourceLocale: 'es',
        targetLocale: 'en',
        format: 'text',
      })
      .catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(TranslationError);
    expect((failure as TranslationError).status).toBe(500);
    expect((failure as Error).message).not.toContain('Hola');
  });

  it('lists languages and reports health from them', async () => {
    const pool = mockAgent.get('https://lt.example');
    pool
      .intercept({ method: 'GET', path: '/languages' })
      .reply(200, [{ code: 'en' }, { code: 'es' }]);
    pool.intercept({ method: 'GET', path: '/languages' }).reply(200, [{ code: 'en' }]);
    pool.intercept({ method: 'GET', path: '/languages' }).reply(503, {});
    expect(await provider().supportedLocales()).toEqual(['en', 'es']);
    expect(await provider().healthcheck()).toBe(true);
    expect(await provider().healthcheck()).toBe(false);
  });
});

describe('deepl driver', () => {
  it('uses the free host for :fx keys, the auth header and DeepL codes', async () => {
    mockAgent
      .get('https://api-free.deepl.com')
      .intercept({
        method: 'POST',
        path: '/v2/translate',
        headers: { authorization: 'DeepL-Auth-Key abc:fx' },
      })
      .reply(200, { translations: [{ text: 'Hola', detected_source_language: 'EN' }] });
    const provider = createDeepLProvider({ apiKey: 'abc:fx', fetch: mockFetch });
    const result = await provider.translate({
      text: 'Hello',
      sourceLocale: 'en',
      targetLocale: 'es',
      format: 'text',
    });
    expect(result).toEqual({ text: 'Hola', detectedSourceLocale: 'en' });
    expect(bodies[0]).toEqual({ text: ['Hello'], source_lang: 'EN', target_lang: 'ES' });
  });

  it('asks for a regional English target and HTML tag handling', async () => {
    mockAgent
      .get('https://api.deepl.com')
      .intercept({ method: 'POST', path: '/v2/translate' })
      .reply(200, { translations: [{ text: '<b>Hello</b>' }] });
    const provider = createDeepLProvider({ apiKey: 'pro-key', fetch: mockFetch });
    await provider.translate({
      text: '<b>Hola</b>',
      sourceLocale: 'es',
      targetLocale: 'en',
      format: 'html',
    });
    expect(bodies[0]).toMatchObject({ target_lang: 'EN-US', tag_handling: 'html' });
  });
});

describe('llm driver', () => {
  it('sends the fixed system prompt and the text as the only user message', async () => {
    const calls: ChatInput[] = [];
    const provider = createLlmProvider({
      baseUrl: 'https://llm.example',
      fetch: mockFetch,
      async chat(input) {
        calls.push(input);
        return {
          message: { role: 'assistant', content: 'Hello' },
          usage: { inputTokens: 1, outputTokens: 1, durationMs: 1 },
          model: 'm',
        };
      },
    });
    const result = await provider.translate({
      text: 'Hola',
      sourceLocale: 'es',
      targetLocale: 'en',
      format: 'text',
      glossary: { Mjolnir: 'Mjolnir' },
    });
    expect(result.text).toBe('Hello');
    expect(calls[0]?.messages).toEqual([{ role: 'user', content: 'Hola' }]);
    expect(calls[0]?.system).toContain('"es"');
    expect(calls[0]?.system).toContain('"Mjolnir" → "Mjolnir"');
    expect(calls[0]?.tools).toBeUndefined();
  });

  it('is built by the factory on the OpenAI-compatible chat endpoint', async () => {
    mockAgent
      .get('https://llm.example')
      .intercept({ method: 'POST', path: '/chat/completions' })
      .reply(200, {
        model: 'translate-model',
        choices: [{ message: { content: 'Good morning' } }],
        usage: { prompt_tokens: 3, completion_tokens: 2 },
      });
    const provider = createTranslationProvider(
      {
        provider: 'llm',
        baseUrl: 'https://llm.example',
        apiKey: 'k',
        model: 'translate-model',
        source: 'platform',
      },
      mockFetch,
    );
    const result = await createTranslator(provider).translate({
      text: 'Buenos días',
      sourceLocale: 'es',
      targetLocale: 'en',
    });
    expect(result.text).toBe('Good morning');
    const request = bodies[0] as {
      model: string;
      messages: Array<{ role: string; content: string }>;
    };
    expect(request.model).toBe('translate-model');
    expect(request.messages.at(-1)).toEqual({ role: 'user', content: 'Buenos días' });
  });
});
