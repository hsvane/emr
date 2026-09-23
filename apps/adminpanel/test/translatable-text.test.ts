/** Which text `<TranslatableText>` shows (spec §15.4): reviewed → machine → original. */
import { describe, expect, it } from 'vitest';

import type { TranslatableValue } from '@/features/translations/api';
import { asTranslatable, baseLanguage, pickDisplayed } from '@/features/translations/display';

const variant = (text: string, status: 'machine' | 'reviewed', stale = false) => ({
  text,
  status,
  stale,
  provider: 'libretranslate',
  updatedAt: '2026-09-22T00:00:00.000Z',
});

describe('translatable text display', () => {
  it('normalizes a plain string and drops empty values', () => {
    expect(asTranslatable('Hola', 'es')).toEqual({ text: 'Hola', locale: 'es', translations: {} });
    expect(asTranslatable('', 'es')).toBeNull();
    expect(asTranslatable(null, 'es')).toBeNull();
  });

  it('shows the original when there is no translation for the viewer', () => {
    const value: TranslatableValue = { text: 'Hola', locale: 'es', translations: {} };
    expect(pickDisplayed(value, 'en')).toEqual({
      text: 'Hola',
      origin: 'original',
      stale: false,
      locale: 'es',
    });
  });

  it('prefers the stored translation, labelled with its status and staleness', () => {
    const value: TranslatableValue = {
      text: 'Hola',
      locale: 'es',
      translations: { en: variant('Hello', 'reviewed', true) },
    };
    expect(pickDisplayed(value, 'en')).toEqual({
      text: 'Hello',
      origin: 'reviewed',
      stale: true,
      locale: 'en',
    });
  });

  it('shows the original to a viewer who reads its language', () => {
    const value: TranslatableValue = {
      text: 'Hola',
      locale: 'es-MX',
      translations: { es: variant('Hola', 'machine') },
    };
    expect(pickDisplayed(value, 'es').origin).toBe('original');
    expect(baseLanguage('es-MX')).toBe('es');
  });
});
