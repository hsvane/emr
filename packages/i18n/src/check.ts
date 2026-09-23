/**
 * Catalog consistency checks behind `pnpm i18n:check` (spec §15.2): every locale must carry
 * exactly the keys of `en`, no value may be empty, keys nobody references are reported and a
 * key the code asks for that `en` does not define fails the check.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

import { flattenCatalog, type Catalog } from './index.js';

export interface LoadedCatalogs {
  /** locale → namespace → flattened keys. */
  locales: Record<string, Record<string, Record<string, string>>>;
}

export interface CatalogReport {
  /** locale → namespace → keys present in the source locale but not here. */
  missing: Record<string, Record<string, string[]>>;
  /** locale → namespace → keys present here but not in the source locale. */
  extra: Record<string, Record<string, string[]>>;
  /** locale → `namespace.key` entries whose value is empty. */
  empty: Record<string, string[]>;
  /** `namespace.key` entries of the source locale referenced by no source file. */
  unused: string[];
  /** `namespace.key` entries the code references literally that the source locale lacks. */
  undefined: string[];
  ok: boolean;
}

export function readCatalogs(messagesDir: string): LoadedCatalogs {
  const locales: LoadedCatalogs['locales'] = {};
  for (const locale of readdirSync(messagesDir)) {
    const dir = join(messagesDir, locale);
    if (!statSync(dir).isDirectory()) continue;
    const namespaces: Record<string, Record<string, string>> = {};
    for (const file of readdirSync(dir)) {
      if (extname(file) !== '.json') continue;
      const raw = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Catalog;
      namespaces[basename(file, '.json')] = flattenCatalog(raw);
    }
    locales[locale] = namespaces;
  }
  return { locales };
}

/** Recursively lists `.ts`/`.tsx`/`.js`/`.jsx` files under `dir`, skipping generated trees. */
export function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry === 'node_modules' || entry === 'dist' || entry === 'generated') continue;
    const path = join(dir, entry);
    const info = statSync(path);
    if (info.isDirectory()) out.push(...listSourceFiles(path));
    else if (/\.(?:[cm]?[jt]s|[jt]sx)$/.test(entry)) out.push(path);
  }
  return out;
}

/**
 * A key counts as used when a source file contains it literally (`'home.title'`,
 * `'common:home.title'`) or builds it from a template that starts with one of its ancestors
 * (`` `home.status.${status}` ``, `` `errors:${code}` ``). In a dynamic namespace the code picks the
 * key from a runtime value (`emails` by template name, `validation` by Ajv keyword): a flat key
 * always counts as used, a nested one when its top-level segment is quoted somewhere.
 */
export function findUnusedKeys(
  catalogs: Record<string, Record<string, string>>,
  sources: string[],
  dynamicNamespaces: readonly string[] = [],
): string[] {
  const text = sources.join('\n');
  const unused: string[] = [];
  for (const [namespace, keys] of Object.entries(catalogs)) {
    const dynamic = dynamicNamespaces.includes(namespace);
    for (const key of Object.keys(keys)) {
      if (isKeyUsed(text, namespace, key) || isKeyUsed(text, namespace, pluralBase(key))) continue;
      if (
        dynamic &&
        (!key.includes('.') || isKeyUsed(text, namespace, key.split('.')[0] as string))
      )
        continue;
      unused.push(`${namespace}.${key}`);
    }
  }
  return unused;
}

/** i18next plural forms: `item_one`, `item_other`, … are all asked for as `item`. */
function pluralBase(key: string): string {
  return key.replace(/_(?:zero|one|two|few|many|other)$/, '');
}

function isKeyUsed(text: string, namespace: string, key: string): boolean {
  const quoted = (value: string): boolean =>
    text.includes(`'${value}'`) || text.includes(`"${value}"`) || text.includes(`\`${value}\``);
  if (quoted(key) || quoted(`${namespace}:${key}`)) return true;
  const parts = key.split('.');
  for (let depth = parts.length - 1; depth >= 0; depth -= 1) {
    const prefix = parts.slice(0, depth).join('.');
    const templates =
      depth === 0 ? [`\`${namespace}:\${`] : [`\`${prefix}.\${`, `\`${namespace}:${prefix}.\${`];
    if (templates.some((template) => text.includes(template))) return true;
  }
  return false;
}

const PANEL_CALL = /\bt\(\s*['"]([^'"$]+)['"]/g;
const PANEL_NAMESPACE = /\buseTranslation\(\s*'(\w+)'/;
const API_CALL = /\bt\(\s*[\w.]+,\s*'(\w+)',\s*'([^'$]+)'/g;

/**
 * Literal keys the code asks for that the source catalogs do not define: panel calls
 * (`t('ns:key')`, `t('key')` in the file's `useTranslation('ns')` namespace, `common` by default)
 * and API calls (`t(locale, 'ns', 'key')`). Templated
 * keys cannot be checked and are skipped; i18next plural forms (`key_one`, `key_other`) count.
 */
export function findUndefinedKeys(
  catalogs: Record<string, Record<string, string>>,
  sources: string[],
): string[] {
  const seen = new Set<string>();
  const defined = (namespace: string, key: string): boolean => {
    const keys = catalogs[namespace];
    if (!keys) return false;
    return key in keys || `${key}_one` in keys || `${key}_other` in keys;
  };
  for (const text of sources) {
    const fileNamespace = PANEL_NAMESPACE.exec(text)?.[1] ?? 'common';
    for (const match of text.matchAll(PANEL_CALL)) {
      const raw = match[1] as string;
      const [namespace, key] = raw.includes(':') ? raw.split(':', 2) : [fileNamespace, raw];
      if (!namespace || !key || !(namespace in catalogs)) continue;
      if (!defined(namespace, key)) seen.add(`${namespace}.${key}`);
    }
    for (const match of text.matchAll(API_CALL)) {
      const namespace = match[1] as string;
      const key = match[2] as string;
      if (!(namespace in catalogs)) continue;
      if (!defined(namespace, key)) seen.add(`${namespace}.${key}`);
    }
  }
  return [...seen].sort();
}

export interface CheckOptions {
  source?: string;
  /** Source texts to scan for key usage; `undefined` skips the unused report. */
  sources?: string[];
  /** Namespaces whose keys the code selects at runtime; see `findUnusedKeys`. */
  dynamicNamespaces?: readonly string[];
}

export function checkCatalogs(loaded: LoadedCatalogs, options: CheckOptions = {}): CatalogReport {
  const sourceLocale = options.source ?? 'en';
  const source = loaded.locales[sourceLocale];
  if (!source) throw new Error(`source locale ${sourceLocale} has no catalogs`);

  const report: CatalogReport = {
    missing: {},
    extra: {},
    empty: {},
    unused: [],
    undefined: [],
    ok: true,
  };
  for (const [locale, namespaces] of Object.entries(loaded.locales)) {
    for (const [namespace, keys] of Object.entries(namespaces)) {
      const empty = Object.entries(keys)
        .filter(([, value]) => value.trim() === '')
        .map(([key]) => `${namespace}.${key}`);
      if (empty.length) (report.empty[locale] ??= []).push(...empty);
    }
    if (locale === sourceLocale) continue;
    for (const [namespace, sourceKeys] of Object.entries(source)) {
      const keys = namespaces[namespace] ?? {};
      const missing = Object.keys(sourceKeys).filter((key) => !(key in keys));
      if (missing.length) (report.missing[locale] ??= {})[namespace] = missing;
    }
    for (const [namespace, keys] of Object.entries(namespaces)) {
      const sourceKeys = source[namespace] ?? {};
      const extra = Object.keys(keys).filter((key) => !(key in sourceKeys));
      if (extra.length) (report.extra[locale] ??= {})[namespace] = extra;
    }
  }
  if (options.sources) {
    report.unused = findUnusedKeys(source, options.sources, options.dynamicNamespaces);
    report.undefined = findUndefinedKeys(source, options.sources);
  }
  report.ok =
    Object.keys(report.missing).length === 0 &&
    Object.keys(report.extra).length === 0 &&
    Object.keys(report.empty).length === 0 &&
    report.undefined.length === 0;
  return report;
}
