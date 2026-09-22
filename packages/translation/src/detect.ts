/**
 * Source-locale detection (spec §15.4). `source_locale` defaults to the author's locale; a text of
 * at least `DETECTION_MIN_LENGTH` characters is run through `tinyld`, and a confident
 * disagreement wins (the UI shows the author a hint they can correct). Short texts are left alone:
 * detection on "ok thanks" is noise.
 */
import { detectAll } from 'tinyld';

export const DETECTION_MIN_LENGTH = 20;
/** `tinyld` accuracy above which a detected language overrides the author's locale. */
export const DEFAULT_DETECTION_THRESHOLD = 0.7;

export interface DetectedLanguage {
  locale: string;
  confidence: number;
}

/** The most likely language of `text`, or `null` when it is too short or nothing is confident. */
export function detectLanguage(
  text: string,
  options: { threshold?: number; minLength?: number } = {},
): DetectedLanguage | null {
  const trimmed = text.trim();
  if (trimmed.length < (options.minLength ?? DETECTION_MIN_LENGTH)) return null;
  const [best] = detectAll(trimmed);
  if (!best || best.accuracy < (options.threshold ?? DEFAULT_DETECTION_THRESHOLD)) return null;
  return { locale: best.lang, confidence: best.accuracy };
}

/**
 * Maps a language tag onto the locales the deployment knows (`APP_SUPPORTED_LOCALES` plus any the
 * provider adds): an exact match wins, then the base language (`es-MX` → `es`), then a regional
 * variant of the base (`pt` → `pt-BR`). `null` when nothing fits.
 */
export function normalizeLocale(
  tag: string | null | undefined,
  supported: readonly string[],
): string | null {
  if (!tag) return null;
  const wanted = tag.trim().replace('_', '-').toLowerCase();
  if (!wanted) return null;
  const exact = supported.find((locale) => locale.toLowerCase() === wanted);
  if (exact) return exact;
  const base = wanted.split('-')[0] as string;
  return (
    supported.find((locale) => locale.toLowerCase() === base) ??
    supported.find((locale) => locale.toLowerCase().split('-')[0] === base) ??
    null
  );
}

export interface SourceLocale {
  locale: string;
  /** The detector overrode the author's locale; the panel offers to correct it. */
  detected: boolean;
  confidence?: number;
}

/** The locale to store next to a translatable field (`<field>_locale`). */
export function resolveSourceLocale(input: {
  text: string;
  authorLocale: string;
  supported: readonly string[];
  threshold?: number;
}): SourceLocale {
  const fallback = normalizeLocale(input.authorLocale, input.supported) ?? input.authorLocale;
  const found = detectLanguage(
    input.text,
    input.threshold !== undefined ? { threshold: input.threshold } : {},
  );
  const detected = found ? normalizeLocale(found.locale, input.supported) : null;
  if (!found || !detected || detected === fallback) return { locale: fallback, detected: false };
  return { locale: detected, detected: true, confidence: found.confidence };
}
