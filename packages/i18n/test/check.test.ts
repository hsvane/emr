import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { checkCatalogs, findUndefinedKeys, findUnusedKeys, readCatalogs } from '../src/check.js';
import { flattenCatalog, loadCatalog, negotiateLocale } from '../src/index.js';

const messages = resolve(import.meta.dirname, '../messages');

describe('catalogs', () => {
  it('ship every namespace complete in every locale', () => {
    const report = checkCatalogs(readCatalogs(messages));
    expect(report).toMatchObject({ missing: {}, extra: {}, empty: {}, ok: true });
  });

  it('load lazily by locale and namespace', async () => {
    const es = await loadCatalog('es', 'common');
    expect(flattenCatalog(es)['nav.home']).toBe('Inicio');
  });
});

describe('checkCatalogs', () => {
  it('reports missing, extra and empty keys against en', () => {
    const report = checkCatalogs({
      locales: {
        en: { common: { 'a.b': 'x', c: 'y' } },
        es: { common: { 'a.b': '', d: 'z' } },
      },
    });
    expect(report.missing).toEqual({ es: { common: ['c'] } });
    expect(report.extra).toEqual({ es: { common: ['d'] } });
    expect(report.empty).toEqual({ es: ['common.a.b'] });
    expect(report.ok).toBe(false);
  });
});

describe('findUnusedKeys', () => {
  it('accepts literal keys, namespaced keys and template prefixes', () => {
    const catalogs = {
      common: { 'home.title': 'x', 'home.status.ok': 'y', 'home.status.fail': 'z', orphan: 'o' },
      errors: { not_found: 'n', forbidden: 'f' },
    };
    const sources = [
      "t('home.title')",
      't(`home.status.${status}`)',
      't(`errors:${problem.code}`)',
    ];
    expect(findUnusedKeys(catalogs, sources)).toEqual(['common.orphan']);
  });

  it('counts dynamic namespaces by template name and flat keyword', () => {
    const catalogs = {
      emails: { 'invitation.subject': 'a', 'otp.subject': 'b' },
      validation: { required: 'r', minLength: 'm' },
    };
    const sources = ["template: 'invitation'", "t(locale, 'validation', field.code)"];
    expect(findUnusedKeys(catalogs, sources, ['emails', 'validation'])).toEqual([
      'emails.otp.subject',
    ]);
  });
});

describe('findUndefinedKeys', () => {
  it('resolves panel and API literals against the source catalogs', () => {
    const catalogs = {
      common: { 'home.title': 'x', 'items_one': 'i', 'items_other': 'j' },
      auth: { 'login.title': 'l' },
      errors: { not_found: 'n' },
    };
    const panel = [
      "const { t } = useTranslation(); t('home.title'); t('items'); t('auth:login.title'); t('home.missing')",
      "const { t } = useTranslation('auth'); t('login.title'); t('login.gone'); t(`login.${kind}`)",
    ];
    const api = ["t(locale, 'errors', 'not_found'); t(ctx.locale, 'errors', 'teapot')"];
    expect(findUndefinedKeys(catalogs, [...panel, ...api])).toEqual([
      'auth.login.gone',
      'common.home.missing',
      'errors.teapot',
    ]);
  });

  it('fails the report', () => {
    const report = checkCatalogs(
      { locales: { en: { common: { a: 'x' } } } },
      { sources: ["t('b')"] },
    );
    expect(report.undefined).toEqual(['common.b']);
    expect(report.ok).toBe(false);
  });
});

describe('negotiateLocale', () => {
  it('matches exact, then language, then falls back', () => {
    expect(negotiateLocale(['es-MX', 'en'])).toBe('es');
    expect(negotiateLocale(['fr-FR'])).toBe('en');
    expect(negotiateLocale(['EN-us'])).toBe('en');
  });
});
