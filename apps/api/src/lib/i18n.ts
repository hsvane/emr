/**
 * Server-side message lookup (spec §15.2). The API only needs a few namespaces (problem titles,
 * validation messages, the auth flows and the registration's default next step), so it bundles
 * the catalogs statically instead of loading them lazily like the panel. Falls back to `en`, then
 * to the key itself.
 */
import { DEFAULT_LOCALE, flattenCatalog, type Catalog } from '@mjolnir/i18n';
import enAuth from '@mjolnir/i18n/messages/en/auth.json' with { type: 'json' };
import enErrors from '@mjolnir/i18n/messages/en/errors.json' with { type: 'json' };
import enPatients from '@mjolnir/i18n/messages/en/patients.json' with { type: 'json' };
import enValidation from '@mjolnir/i18n/messages/en/validation.json' with { type: 'json' };
import enWhatsapp from '@mjolnir/i18n/messages/en/whatsapp.json' with { type: 'json' };
import esAuth from '@mjolnir/i18n/messages/es/auth.json' with { type: 'json' };
import esErrors from '@mjolnir/i18n/messages/es/errors.json' with { type: 'json' };
import esPatients from '@mjolnir/i18n/messages/es/patients.json' with { type: 'json' };
import esValidation from '@mjolnir/i18n/messages/es/validation.json' with { type: 'json' };
import esWhatsapp from '@mjolnir/i18n/messages/es/whatsapp.json' with { type: 'json' };

export type ServerNamespace = 'errors' | 'auth' | 'validation' | 'whatsapp' | 'patients';

const catalogs: Record<string, Partial<Record<ServerNamespace, Record<string, string>>>> = {
  en: {
    errors: flattenCatalog(enErrors as Catalog),
    auth: flattenCatalog(enAuth as Catalog),
    validation: flattenCatalog(enValidation as Catalog),
    whatsapp: flattenCatalog(enWhatsapp as Catalog),
    patients: flattenCatalog(enPatients as Catalog),
  },
  es: {
    errors: flattenCatalog(esErrors as Catalog),
    auth: flattenCatalog(esAuth as Catalog),
    validation: flattenCatalog(esValidation as Catalog),
    whatsapp: flattenCatalog(esWhatsapp as Catalog),
    patients: flattenCatalog(esPatients as Catalog),
  },
};

function lookup(locale: string, namespace: ServerNamespace, key: string): string | undefined {
  const exact = catalogs[locale]?.[namespace]?.[key];
  if (exact !== undefined) return exact;
  const language = locale.split('-')[0] ?? locale;
  return catalogs[language]?.[namespace]?.[key];
}

/** Message `key` of `namespace` in `locale`, with `{name}` placeholders replaced from `params`. */
export function t(
  locale: string,
  namespace: ServerNamespace,
  key: string,
  params: Record<string, string | number> = {},
): string {
  const message = lookup(locale, namespace, key) ?? lookup(DEFAULT_LOCALE, namespace, key) ?? key;
  return message.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}
