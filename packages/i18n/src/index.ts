/**
 * Message catalogs (spec §15.2). `messages/<locale>/<namespace>.json`; `en` is the source of
 * truth and every other locale must ship the same keys (`pnpm i18n:check`).
 *
 * This entry is browser-safe: the panel loads one namespace at a time through `loadCatalog`,
 * which Vite turns into one lazily loaded chunk per locale and namespace.
 */
export const SUPPORTED_LOCALES = ['en', 'es'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

/** Namespaces that exist today; the rest of §15.2 arrive with the stages that need them. */
export const NAMESPACES = [
  'common',
  'errors',
  'auth',
  'validation',
  'enums',
  'settings',
  'emails',
  'jobs',
  'platform',
  'inbox',
  'channels',
  'ai',
  'translations',
  'whatsapp',
  'patients',
  'rounds',
  'admin',
  'reports',
  'chart',
  'surgery',
  'screening',
] as const;
export type Namespace = (typeof NAMESPACES)[number];

/** A catalog is nested JSON whose leaves are message strings. */
export type Catalog = { [key: string]: string | Catalog };

export function isLocale(value: string): value is Locale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export function isNamespace(value: string): value is Namespace {
  return (NAMESPACES as readonly string[]).includes(value);
}

/** Picks the best supported locale for a list of preferences (e.g. `navigator.languages`). */
export function negotiateLocale(
  preferred: readonly string[],
  supported: readonly string[] = SUPPORTED_LOCALES,
  fallback: string = DEFAULT_LOCALE,
): string {
  for (const candidate of preferred) {
    const lower = candidate.toLowerCase();
    const exact = supported.find((locale) => locale.toLowerCase() === lower);
    if (exact) return exact;
    const language = lower.split('-')[0];
    const partial = supported.find((locale) => locale.toLowerCase().split('-')[0] === language);
    if (partial) return partial;
  }
  return fallback;
}

/** Loads one namespace of one locale. Unknown combinations reject like a missing module. */
export async function loadCatalog(locale: Locale, namespace: Namespace): Promise<Catalog> {
  const module = (await import(`../messages/${locale}/${namespace}.json`)) as {
    default: Catalog;
  };
  return module.default;
}

/** Flattens a catalog to dot-separated keys, the form `i18n:check` compares. */
export function flattenCatalog(catalog: Catalog, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(catalog)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out[path] = value;
    else Object.assign(out, flattenCatalog(value, path));
  }
  return out;
}
