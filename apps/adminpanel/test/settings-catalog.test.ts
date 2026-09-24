/** Every registry setting renders with a label, a help text and a tab (spec §11.4, §16.5). */
import { describe, expect, it } from 'vitest';

import enSettings from '@mjolnir/i18n/messages/en/settings.json' with { type: 'json' };
import esSettings from '@mjolnir/i18n/messages/es/settings.json' with { type: 'json' };
import { allSettings } from '@mjolnir/schemas';

import { SETTINGS_TABS, messagePath } from '@/features/settings/schema';

function lookup(catalog: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      catalog,
    );
}

describe('settings catalog', () => {
  it('has a label and a help text in en and es for every key', () => {
    for (const setting of allSettings()) {
      for (const [locale, catalog] of [
        ['en', enSettings],
        ['es', esSettings],
      ] as const) {
        const path = messagePath(setting.key);
        expect(typeof lookup(catalog, `${path}.label`), `${locale} ${path}.label`).toBe('string');
        expect(typeof lookup(catalog, `${path}.help`), `${locale} ${path}.help`).toBe('string');
      }
    }
  });

  it('places every group in a tab explicitly and names it in en and es', () => {
    const placed = new Set<string>(Object.values(SETTINGS_TABS).flat());
    for (const setting of allSettings()) {
      expect(placed.has(setting.group), `group ${setting.group} has no tab`).toBe(true);
      expect(typeof lookup(enSettings, `groups.${setting.group}`), setting.group).toBe('string');
      expect(typeof lookup(esSettings, `groups.${setting.group}`), setting.group).toBe('string');
    }
  });
});
