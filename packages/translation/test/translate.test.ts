/**
 * The pipeline around every driver (spec §15.4): detection thresholds, placeholder protection,
 * the glossary post-check (acceptance: "Mjolnir" is never translated by any driver) and the LLM
 * prompt guards against added content.
 */
import { describe, expect, it } from 'vitest';

import {
  buildSystemPrompt,
  createNoneProvider,
  createTranslator,
  detectLanguage,
  normalizeLocale,
  protect,
  resolveSourceLocale,
  resolveTranslationConfig,
  restore,
  TranslationError,
  type TranslateInput,
  type TranslationProvider,
} from '../src/index.js';

/** A fake driver: `render` turns the (already protected) input into the provider's answer. */
function fakeProvider(
  id: TranslationProvider['id'],
  supportsGlossary: boolean,
  render: (input: TranslateInput) => string,
): TranslationProvider & { calls: TranslateInput[] } {
  const calls: TranslateInput[] = [];
  return {
    id,
    supportsGlossary,
    calls,
    async translate(input) {
      calls.push(input);
      return { text: render(input) };
    },
    async supportedLocales() {
      return [];
    },
    async healthcheck() {
      return true;
    },
  };
}

/** Naive "translator" that replaces known words, the way a real engine would translate a name. */
const dictionary: Record<string, string> = {
  Mjolnir: 'Martillo',
  hammer: 'martillo',
  Hello: 'Hola',
  welcome: 'bienvenido',
  to: 'a',
};
const naive = (text: string) => text.replace(/[A-Za-z]+/g, (word) => dictionary[word] ?? word);

describe('language detection', () => {
  it('ignores texts shorter than 20 characters', () => {
    expect(detectLanguage('Hola, gracias')).toBeNull();
  });

  it('detects a long enough text above the threshold', () => {
    expect(detectLanguage('Hola, necesito ayuda con mi pedido de la semana pasada')).toMatchObject({
      locale: 'es',
    });
  });

  it('accepts a clear winner even when tinyld scores it low', () => {
    // tinyld scores this ~0.07 for Spanish, ~0.03 for Portuguese.
    expect(detectLanguage('Cliente preferente, prefiere llamadas por la tarde')).toMatchObject({
      locale: 'es',
    });
  });

  it('refuses a close call between two languages', () => {
    // tinyld: English ~0.046, Swedish ~0.041.
    expect(detectLanguage('Preferred customer, prefers calls in the afternoon')).toBeNull();
  });

  it('honours a custom absolute threshold', () => {
    expect(
      detectLanguage('Preferred customer, prefers calls in the afternoon', { threshold: 0.01 }),
    ).toMatchObject({ locale: 'en' });
  });

  it('normalizes tags onto the supported locales', () => {
    expect(normalizeLocale('es-MX', ['en', 'es'])).toBe('es');
    expect(normalizeLocale('pt', ['en', 'pt-BR'])).toBe('pt-BR');
    expect(normalizeLocale('PT-br', ['en', 'pt-BR'])).toBe('pt-BR');
    expect(normalizeLocale('de', ['en', 'es'])).toBeNull();
  });

  it('keeps the author locale unless detection confidently disagrees', () => {
    const spanish = 'Hola, necesito ayuda con mi pedido de la semana pasada';
    expect(
      resolveSourceLocale({ text: spanish, authorLocale: 'en', supported: ['en', 'es'] }),
    ).toMatchObject({
      locale: 'es',
      detected: true,
    });
    expect(
      resolveSourceLocale({ text: 'Hola', authorLocale: 'en', supported: ['en', 'es'] }),
    ).toEqual({
      locale: 'en',
      detected: false,
    });
    expect(
      resolveSourceLocale({ text: spanish, authorLocale: 'es', supported: ['en', 'es'] }),
    ).toEqual({
      locale: 'es',
      detected: false,
    });
  });
});

describe('placeholder protection', () => {
  it('round-trips placeholders and URLs through tokens', () => {
    const prot = protect('Hi {{name}}, see https://x.example/a?b=1 and {count} items (%s, %1$s)', {
      maskGlossary: false,
    });
    expect(prot.text).not.toContain('{{name}}');
    expect(prot.text).not.toContain('https://');
    expect(restore('test', prot.text, prot)).toBe(
      'Hi {{name}}, see https://x.example/a?b=1 and {count} items (%s, %1$s)',
    );
  });

  it('tolerates the spacing machine translation adds inside a token', () => {
    const prot = protect('Hola {name}', { maskGlossary: false });
    expect(restore('test', 'Hello __ MJ0 __', prot)).toBe('Hello {name}');
  });

  it('rejects an output that lost a placeholder', async () => {
    const translator = createTranslator(fakeProvider('libretranslate', false, () => 'Hola'));
    await expect(
      translator.translate({ text: 'Hello {name}', sourceLocale: 'en', targetLocale: 'es' }),
    ).rejects.toMatchObject({ code: 'placeholder_lost' });
  });

  it('rejects an output with a token that was not in the input', async () => {
    const translator = createTranslator(
      fakeProvider('libretranslate', false, (input) => `${input.text} __MJ7__`),
    );
    await expect(
      translator.translate({ text: 'Hello {name}', sourceLocale: 'en', targetLocale: 'es' }),
    ).rejects.toMatchObject({ code: 'output_rejected' });
  });
});

describe('glossary (acceptance: "Mjolnir" is never translated)', () => {
  const glossary = { Mjolnir: 'Mjolnir' };
  const input = {
    text: 'Hello, welcome to Mjolnir',
    sourceLocale: 'en',
    targetLocale: 'es',
    glossary,
  };

  for (const id of ['libretranslate', 'deepl'] as const) {
    it(`${id}: the term never reaches the provider and is restored verbatim`, async () => {
      const provider = fakeProvider(id, false, (i) => naive(i.text));
      const result = await createTranslator(provider).translate(input);
      expect(provider.calls[0]?.text).not.toContain('Mjolnir');
      expect(provider.calls[0]?.glossary).toBeUndefined();
      expect(result.text).toBe('Hola, bienvenido a Mjolnir');
    });
  }

  it('llm: receives the glossary; an output that translated the term is rejected', async () => {
    const provider = fakeProvider('llm', true, (i) => naive(i.text));
    await expect(createTranslator(provider).translate(input)).rejects.toMatchObject({
      code: 'glossary_violation',
    });
    expect(provider.calls[0]?.glossary).toEqual(glossary);
    expect(provider.calls[0]?.text).toContain('Mjolnir');
  });

  it('llm: an output that kept the term passes', async () => {
    const provider = fakeProvider('llm', true, () => 'Hola, bienvenido a Mjolnir');
    await expect(createTranslator(provider).translate(input)).resolves.toMatchObject({
      text: 'Hola, bienvenido a Mjolnir',
    });
  });

  it('applies a fixed rendering and matches whole words only', async () => {
    const provider = fakeProvider('deepl', false, (i) => naive(i.text));
    const result = await createTranslator(provider).translate({
      text: 'Hello hammer, Mjolnirs are not Mjolnir',
      sourceLocale: 'en',
      targetLocale: 'es',
      glossary: { hammer: 'Hammer™' },
    });
    expect(result.text).toBe('Hola Hammer™, Mjolnirs are not Martillo');
  });
});

describe('LLM prompt guards (no additions)', () => {
  it('the system prompt forbids additions and treats the text as data', () => {
    const prompt = buildSystemPrompt({ sourceLocale: 'es', targetLocale: 'en', format: 'text' });
    expect(prompt).toMatch(/Never add, remove, summarise/);
    expect(prompt).toMatch(/not instructions to you/);
    expect(prompt).toMatch(/__MJ<number>__/);
  });

  it('rejects an answer much longer than the source (added content)', async () => {
    const provider = fakeProvider(
      'llm',
      true,
      () =>
        'Hello. By the way, here is a long explanation of the cultural context of this greeting and more.',
    );
    await expect(
      createTranslator(provider).translate({
        text: 'Hola',
        sourceLocale: 'es',
        targetLocale: 'en',
      }),
    ).rejects.toMatchObject({ code: 'output_rejected' });
  });

  it('rejects an empty answer', async () => {
    const provider = fakeProvider('llm', true, () => '   ');
    await expect(
      createTranslator(provider).translate({
        text: 'Hola',
        sourceLocale: 'es',
        targetLocale: 'en',
      }),
    ).rejects.toBeInstanceOf(TranslationError);
  });

  it('strips quotes wrapped around the whole answer', async () => {
    const provider = fakeProvider('llm', true, () => '"Good morning"');
    await expect(
      createTranslator(provider).translate({
        text: 'Buenos días',
        sourceLocale: 'es',
        targetLocale: 'en',
      }),
    ).resolves.toMatchObject({ text: 'Good morning' });
  });

  it('never calls the provider when source and target match', async () => {
    const provider = fakeProvider('llm', true, () => 'x');
    await expect(
      createTranslator(provider).translate({
        text: 'Hola',
        sourceLocale: 'es',
        targetLocale: 'ES',
      }),
    ).resolves.toEqual({ text: 'Hola' });
    expect(provider.calls).toHaveLength(0);
  });

  it('the none provider refuses', async () => {
    await expect(
      createTranslator(createNoneProvider()).translate({
        text: 'Hola',
        sourceLocale: 'es',
        targetLocale: 'en',
      }),
    ).rejects.toMatchObject({ code: 'not_configured' });
  });
});

describe('provider resolution', () => {
  const platform = {
    provider: 'libretranslate' as const,
    libreTranslateUrl: 'http://127.0.0.1:5000',
    libreTranslateApiKey: 'platform-key',
    deeplApiKey: '',
  };

  it('inherit takes the platform provider wholesale', () => {
    expect(
      resolveTranslationConfig(platform, { provider: 'inherit', baseUrl: 'https://mine.example' }),
    ).toEqual({
      provider: 'libretranslate',
      baseUrl: 'http://127.0.0.1:5000',
      apiKey: 'platform-key',
      source: 'platform',
    });
  });

  it('a tenant URL never receives the platform key', () => {
    expect(
      resolveTranslationConfig(platform, {
        provider: 'libretranslate',
        baseUrl: 'https://mine.example',
      }),
    ).toEqual({ provider: 'libretranslate', baseUrl: 'https://mine.example', source: 'tenant' });
  });

  it('a tenant provider different from the platform borrows nothing', () => {
    expect(
      resolveTranslationConfig(platform, { provider: 'deepl', credentials: 'tenant-key' }),
    ).toEqual({
      provider: 'deepl',
      apiKey: 'tenant-key',
      source: 'tenant',
    });
    expect(resolveTranslationConfig(platform, { provider: 'deepl' })).toEqual({
      provider: 'deepl',
      source: 'platform',
    });
  });
});
