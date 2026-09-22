/**
 * Provider contract (spec §15.4). A driver translates one text between two locales; everything
 * that must hold for every driver — glossary terms and placeholders surviving untouched, no
 * identifiers in the request — is enforced around it by `createTranslator` (`translate.ts`), so a
 * driver stays a thin HTTP adapter.
 */
import type { AiFetch } from '@mjolnir/ai';

export type TranslationProviderId = 'none' | 'libretranslate' | 'deepl' | 'llm';

export type TranslationFormat = 'text' | 'html';

export interface TranslateInput {
  text: string;
  sourceLocale: string;
  targetLocale: string;
  /**
   * Terms that must not be translated (`term → term`) or must be translated a fixed way
   * (`term → rendering`). Only drivers with `supportsGlossary` receive it; for the others the
   * translator has already replaced every term with a protected token.
   */
  glossary?: Record<string, string>;
  format: TranslationFormat;
  signal?: AbortSignal;
}

export interface TranslateResult {
  text: string;
  detectedSourceLocale?: string;
}

export interface TranslationProvider {
  readonly id: TranslationProviderId;
  /** The driver applies `glossary` itself; otherwise the translator protects the terms. */
  readonly supportsGlossary: boolean;
  translate(input: TranslateInput): Promise<TranslateResult>;
  supportedLocales(): Promise<string[]>;
  healthcheck(): Promise<boolean>;
}

/**
 * The HTTP seam every driver receives. It is the same shape as `@mjolnir/ai`'s `AiFetch` (which
 * the `llm` driver needs anyway), so `apps/api` injects one `safeFetch` wrapper for both
 * (spec §14.5); this package never opens a connection itself.
 */
export type TranslationFetch = AiFetch;
