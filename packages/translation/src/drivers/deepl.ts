/**
 * DeepL API v2. Free-plan keys end in `:fx` and live on a different host. DeepL glossaries are
 * server-side resources with their own lifecycle, so this driver does not use them; the
 * translator protects glossary terms instead (spec §15.4).
 */
import { requestJson, trimBase } from './http.js';
import type { TranslationFetch, TranslationProvider } from '../types.js';

export interface DeepLConfig {
  apiKey: string;
  /** Overrides the host derived from the key (a proxy or a tenant's own endpoint). */
  baseUrl?: string;
  fetch: TranslationFetch;
}

interface DeepLTranslateResponse {
  translations?: Array<{ text?: string; detected_source_language?: string }>;
}

/** DeepL wants upper-case codes and a regional variant for a few target languages. */
function targetCode(locale: string): string {
  const lower = locale.toLowerCase();
  if (lower === 'en') return 'EN-US';
  if (lower === 'pt') return 'PT-BR';
  return locale.toUpperCase();
}

function sourceCode(locale: string): string {
  return (locale.split('-')[0] ?? locale).toUpperCase();
}

export function createDeepLProvider(config: DeepLConfig): TranslationProvider {
  const base = trimBase(
    config.baseUrl ||
      (config.apiKey.endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com'),
  );
  const headers = { authorization: `DeepL-Auth-Key ${config.apiKey}` };
  return {
    id: 'deepl',
    supportsGlossary: false,
    async translate(input) {
      const body = await requestJson<DeepLTranslateResponse>(
        'deepl',
        config.fetch,
        `${base}/v2/translate`,
        {
          method: 'POST',
          headers,
          body: {
            text: [input.text],
            source_lang: sourceCode(input.sourceLocale),
            target_lang: targetCode(input.targetLocale),
            ...(input.format === 'html' ? { tag_handling: 'html' } : {}),
          },
          ...(input.signal ? { signal: input.signal } : {}),
        },
      );
      const first = body.translations?.[0];
      const detected = first?.detected_source_language?.toLowerCase();
      return { text: first?.text ?? '', ...(detected ? { detectedSourceLocale: detected } : {}) };
    },
    async supportedLocales() {
      const languages = await requestJson<Array<{ language?: string }>>(
        'deepl',
        config.fetch,
        `${base}/v2/languages?type=target`,
        { method: 'GET', headers },
      );
      return languages.flatMap((entry) => (entry.language ? [entry.language.toLowerCase()] : []));
    },
    async healthcheck() {
      try {
        await requestJson('deepl', config.fetch, `${base}/v2/usage`, { method: 'GET', headers });
        return true;
      } catch {
        return false;
      }
    },
  };
}
