/**
 * LibreTranslate (self-hosted, compose profile `libretranslate`): `POST /translate` and
 * `GET /languages`. It has no glossary support, so the translator protects glossary terms.
 */
import { requestJson, trimBase } from './http.js';
import type { TranslationFetch, TranslationProvider } from '../types.js';

export interface LibreTranslateConfig {
  url: string;
  apiKey?: string;
  fetch: TranslationFetch;
}

interface LibreTranslateResponse {
  translatedText?: string;
  detectedLanguage?: { language?: string };
}

export function createLibreTranslateProvider(config: LibreTranslateConfig): TranslationProvider {
  const base = trimBase(config.url);
  const languages = async (signal?: AbortSignal) =>
    requestJson<Array<{ code?: string }>>('libretranslate', config.fetch, `${base}/languages`, {
      method: 'GET',
      ...(signal ? { signal } : {}),
    });
  return {
    id: 'libretranslate',
    supportsGlossary: false,
    async translate(input) {
      const body = await requestJson<LibreTranslateResponse>(
        'libretranslate',
        config.fetch,
        `${base}/translate`,
        {
          method: 'POST',
          body: {
            q: input.text,
            source: input.sourceLocale,
            target: input.targetLocale,
            format: input.format,
            ...(config.apiKey ? { api_key: config.apiKey } : {}),
          },
          ...(input.signal ? { signal: input.signal } : {}),
        },
      );
      const detected = body.detectedLanguage?.language;
      return {
        text: body.translatedText ?? '',
        ...(detected ? { detectedSourceLocale: detected } : {}),
      };
    },
    async supportedLocales() {
      return (await languages()).flatMap((entry) => (entry.code ? [entry.code] : []));
    },
    async healthcheck() {
      try {
        return (await languages()).length > 0;
      } catch {
        return false;
      }
    },
  };
}
