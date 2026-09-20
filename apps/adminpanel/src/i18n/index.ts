/**
 * react-i18next wired to the shared catalogs of `packages/i18n` (spec §15.2). Namespaces load
 * lazily per locale; the active locale is negotiated from the saved preference, then the
 * browser languages, then `VITE_DEFAULT_LOCALE`, and is mirrored into `<html lang>` and the
 * `Accept-Language` header of every API call.
 */
import i18next, { type BackendModule, type i18n as I18n } from 'i18next';
import { initReactI18next } from 'react-i18next';

import {
  DEFAULT_LOCALE,
  NAMESPACES,
  isLocale,
  isNamespace,
  loadCatalog,
  negotiateLocale,
  type Locale,
} from '@mjolnir/i18n';

import { setAcceptLanguage } from '@/lib/api';
import { env } from '@/lib/env';

const LOCALE_STORAGE_KEY = 'mjolnir.locale';

const lazyBackend: BackendModule = {
  type: 'backend',
  init() {},
  read(language, namespace, callback) {
    if (!isLocale(language) || !isNamespace(namespace)) {
      callback(null, {});
      return;
    }
    loadCatalog(language, namespace).then(
      (catalog) => callback(null, catalog),
      (error: unknown) => callback(error instanceof Error ? error : new Error(String(error)), null),
    );
  },
};

export function readSavedLocale(storage: Pick<Storage, 'getItem'> | undefined): Locale | undefined {
  try {
    const saved = storage?.getItem(LOCALE_STORAGE_KEY);
    return saved && isLocale(saved) ? saved : undefined;
  } catch {
    return undefined;
  }
}

export function saveLocale(storage: Pick<Storage, 'setItem'> | undefined, locale: Locale): void {
  try {
    storage?.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Storage may be unavailable (private mode, blocked); the preference is a convenience only.
  }
}

export function initialLocale(): Locale {
  const saved = readSavedLocale(typeof localStorage === 'undefined' ? undefined : localStorage);
  if (saved && env.locales.supported.includes(saved)) return saved;
  const preferred = typeof navigator === 'undefined' ? [] : navigator.languages;
  const negotiated = negotiateLocale(preferred, env.locales.supported, env.locales.default);
  return isLocale(negotiated) ? negotiated : env.locales.default;
}

export const i18n: I18n = i18next.createInstance();

export async function initI18n(): Promise<I18n> {
  const lng = initialLocale();
  await i18n
    .use(lazyBackend)
    .use(initReactI18next)
    .init({
      lng,
      fallbackLng: env.locales.default,
      supportedLngs: env.locales.supported,
      load: 'languageOnly',
      ns: [...NAMESPACES],
      defaultNS: 'common',
      interpolation: { escapeValue: false },
      react: { useSuspense: true },
      returnNull: false,
    });
  applyLocale(i18n.language);
  i18n.on('languageChanged', applyLocale);
  return i18n;
}

function applyLocale(language: string): void {
  const locale = isLocale(language) ? language : DEFAULT_LOCALE;
  setAcceptLanguage(locale);
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
}

export async function changeLocale(locale: Locale): Promise<void> {
  await i18n.changeLanguage(locale);
  saveLocale(typeof localStorage === 'undefined' ? undefined : localStorage, locale);
}
