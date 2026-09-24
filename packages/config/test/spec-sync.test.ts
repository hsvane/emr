/**
 * Keeps spec §5.3, `mjolnir.config.example` and `ConfigSchema` in sync (Stage 1 acceptance
 * criterion 8): same keys in the same order, same defaults, and consistent consumers, required
 * flags and secret markers.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseMjolnirConfig } from '../src/parse.js';
import {
  CONFIG_KEYS,
  CONSUMERS,
  RUNTIME_KEYS,
  RuntimeKeysSchema,
  keyMeta,
  type Consumer,
} from '../src/schema.js';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const spec = readFileSync(resolve(ROOT, 'spec.md'), 'utf8');
const example = parseMjolnirConfig(readFileSync(resolve(ROOT, 'mjolnir.config.example'), 'utf8'));

interface SpecRow {
  key: string;
  type: string;
  default: string;
  required: string;
  consumers: string;
}

function specSection(heading: string, next: string): string {
  const start = spec.indexOf(`\n### ${heading}`);
  const end = spec.indexOf(`\n### ${next}`, start + 1);
  if (start === -1 || end === -1) throw new Error(`spec.md sections ${heading}..${next} not found`);
  return spec.slice(start, end);
}

function parseRows(section: string): SpecRow[] {
  const rows: SpecRow[] = [];
  for (const line of section.split('\n')) {
    const match = /^\| `([A-Z0-9_]+)` \|(.*)\|(.*)\|(.*)\|(.*)\|$/.exec(line.trim());
    if (!match) continue;
    rows.push({
      key: match[1]!,
      type: match[2]!.trim(),
      default: match[3]!.trim(),
      required: match[4]!.trim(),
      consumers: match[5]!.trim(),
    });
  }
  return rows;
}

/** Turns the human rendering of the Default column into the value the example file carries. */
function specDefault(rendered: string): string {
  if (rendered === 'empty' || rendered.startsWith('generated')) return '';
  const match = /^`([^`]*)`/.exec(rendered);
  if (!match) throw new Error(`unrecognized default rendering: ${rendered}`);
  return match[1]!;
}

function specConsumers(rendered: string): Set<Consumer> {
  const cleaned = rendered.replace(/\([^)]*\)/g, '');
  const items = cleaned
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const result = new Set<Consumer>();
  for (const item of items) {
    if (item === 'all') for (const consumer of CONSUMERS) result.add(consumer);
    else if (item === 'worker') result.add('api');
    else if ((CONSUMERS as readonly string[]).includes(item)) result.add(item as Consumer);
    else throw new Error(`unknown consumer "${item}" in spec.md §5.3`);
  }
  return result;
}

const MOVED_HEADING = '#### Moved to platform settings';
const keySection = specSection('5.3', '5.4');
const movedStart = keySection.indexOf(MOVED_HEADING);
const movedEnd = keySection.indexOf('\n#### ', movedStart + 1);
if (movedStart === -1 || movedEnd === -1)
  throw new Error('spec.md §5.3 moved-keys table not found');
// The moved-keys table has the same shape; it is checked against RUNTIME_KEYS below.
const rows = parseRows(keySection.slice(0, movedStart) + keySection.slice(movedEnd));
const movedRows = parseRows(keySection.slice(movedStart, movedEnd));
const specKeys = rows.map((row) => row.key);

describe('spec.md §5.3 vs mjolnir.config.example vs ConfigSchema', () => {
  it('lists the keys that moved to platform settings, with their defaults', () => {
    // The table follows the settings registry order, the schema the old file order.
    expect(movedRows.map((row) => row.key).sort()).toEqual([...RUNTIME_KEYS].sort());
    for (const row of movedRows) {
      // Columns: old key | setting | default | tab | notes.
      const def = (RuntimeKeysSchema.properties as Record<string, { default: unknown }>)[row.key]!
        .default;
      const rendered = row.default === '(empty)' ? '' : specDefault(row.default);
      expect(rendered, row.key).toBe(String(def));
      expect(example[row.key], `${row.key} must not be in mjolnir.config.example`).toBeUndefined();
    }
  });

  it('keeps MOVED_KEYS of script/reconfigure.sh equal to RUNTIME_KEYS', () => {
    const script = readFileSync(resolve(ROOT, 'script', 'reconfigure.sh'), 'utf8');
    const block = /\nMOVED_KEYS=\(\r?\n([\s\S]*?)\r?\n\)/.exec(script);
    expect(block, 'MOVED_KEYS=( ... ) in reconfigure.sh').not.toBeNull();
    const listed = block![1]!.split(/\s+/).filter(Boolean);
    expect([...listed].sort()).toEqual([...RUNTIME_KEYS].sort());
  });

  it('lists the same keys in the same order', () => {
    expect(specKeys.length).toBeGreaterThan(50);
    expect(Object.keys(example)).toEqual(specKeys);
    expect(CONFIG_KEYS).toEqual(specKeys);
  });

  it('agrees on every default', () => {
    for (const row of rows) {
      const expected = specDefault(row.default);
      expect(example[row.key], `${row.key} in mjolnir.config.example`).toBe(expected);
      expect(String(keyMeta(row.key as never).default), `${row.key} in ConfigSchema`).toBe(
        expected,
      );
    }
  });

  it('agrees on consumers', () => {
    for (const row of rows) {
      const expected = specConsumers(row.consumers);
      const actual = new Set(keyMeta(row.key as never).consumers);
      expect([...actual].sort(), row.key).toEqual([...expected].sort());
    }
  });

  it('marks exactly the "Required: yes" keys as required', () => {
    for (const row of rows) {
      expect(
        keyMeta(row.key as never).required === true,
        `${row.key} (spec says "${row.required}")`,
      ).toBe(row.required === 'yes');
    }
  });

  it('marks every spec secret (and only credentials besides) as secret', () => {
    // Connection URLs carry credentials, so the schema treats them as secrets too (§5.3 legend).
    const credentialUrls = new Set(['DB_URL', 'DB_ADMIN_URL', 'DB_READONLY_URL', 'REDIS_URL']);
    for (const row of rows) {
      const meta = keyMeta(row.key as never);
      const specSecret =
        row.type.startsWith('secret') ||
        row.type.includes('kid:base64') ||
        row.type.startsWith('base64');
      if (specSecret) {
        expect(meta.secret, `${row.key} is a secret in spec.md`).toBe(true);
      } else if (meta.secret) {
        expect(
          credentialUrls.has(row.key),
          `${row.key} is marked secret in the schema but not in spec.md`,
        ).toBe(true);
      }
    }
  });

  it('marks the generated keys', () => {
    for (const row of rows) {
      const generated = row.default.startsWith('generated');
      expect(keyMeta(row.key as never).generated === true, row.key).toBe(generated);
    }
  });
});
