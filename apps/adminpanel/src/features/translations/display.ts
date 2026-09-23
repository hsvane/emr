/**
 * Which text of a translatable field the panel shows (spec §15.4): reviewed translation, then
 * machine translation, then the original. Pure, so it is unit-tested apart from the component.
 */
import type { TranslatableValue } from './api.js';

export type TranslationOrigin = 'original' | 'machine' | 'reviewed';

/** Base language of a tag (`es-MX` → `es`); translations are stored per supported locale. */
export function baseLanguage(locale: string | null | undefined): string {
  return (locale ?? '').toLowerCase().split('-')[0] ?? '';
}

/** Normalizes what the API returned (a plain string without `?translate=`) to one shape. */
export function asTranslatable(
  value: string | TranslatableValue | null | undefined,
  locale: string | null | undefined,
): TranslatableValue | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') return { text: value, locale: locale ?? null, translations: {} };
  return value;
}

export interface DisplayedText {
  text: string;
  origin: TranslationOrigin;
  stale: boolean;
  /** Locale of the displayed text. */
  locale: string | null;
}

/** The best text for `viewerLocale`: reviewed → machine → original (spec §15.4). */
export function pickDisplayed(value: TranslatableValue, viewerLocale: string): DisplayedText {
  const variant =
    value.translations[viewerLocale] ??
    Object.entries(value.translations).find(
      ([locale]) => baseLanguage(locale) === baseLanguage(viewerLocale),
    )?.[1];
  if (variant && baseLanguage(value.locale) !== baseLanguage(viewerLocale)) {
    return {
      text: variant.text,
      origin: variant.status,
      stale: variant.stale,
      locale: viewerLocale,
    };
  }
  return { text: value.text, origin: 'original', stale: false, locale: value.locale };
}
