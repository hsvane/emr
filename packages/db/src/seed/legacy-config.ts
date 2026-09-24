/**
 * One-time import of the `mjolnir.config` keys that became platform settings (spec §5.3 "Moved
 * to platform settings"). `reconfigure.sh` runs it (`pnpm settings:import-legacy`) before it
 * rewrites `mjolnir.config` without those keys, so an existing install keeps its SMTP, storage,
 * Meta, translation and AI configuration.
 *
 * Rules: a value equal to the registry default or empty is skipped (no row means default); a key
 * that already has a row is never overwritten (the panel wins over the old file); a value that
 * does not satisfy the setting's schema is reported and skipped; secrets are encrypted exactly as
 * the API stores them (AAD `settings.value.<key>`, §14.4).
 */
import { Value } from '@sinclair/typebox/value';
import { inArray } from 'drizzle-orm';
import type { Logger } from 'pino';

import type { MjolnirConfig } from '@mjolnir/config';
import { type KeyProvider, aad, encrypt } from '@mjolnir/crypto';
import { RUNTIME_SETTINGS, type RuntimeSettingSpec } from '@mjolnir/schemas';

import { createSystemPools } from '../client.js';
import { settings } from '../schema/tenant/settings.js';
import type { Db } from '../types.js';

export interface LegacyImportResult {
  imported: string[];
  /** Present in the file but already set in the database: the database value was kept. */
  kept: string[];
  invalid: { envKey: string; message: string }[];
}

/** The raw string of the old file turned into the setting's JSON type. */
function coerce(spec: RuntimeSettingSpec, raw: string): unknown {
  const type = (spec.schema as { type?: string }).type;
  if (type === 'boolean') return raw === 'true' ? true : raw === 'false' ? false : raw;
  if (type === 'integer' || type === 'number') return /^-?\d+$/.test(raw) ? Number(raw) : raw;
  return raw;
}

export async function importLegacySettings(
  db: Db,
  raw: Record<string, string>,
  keys: KeyProvider,
  log: Logger,
): Promise<LegacyImportResult> {
  const result: LegacyImportResult = { imported: [], kept: [], invalid: [] };
  const candidates: { spec: RuntimeSettingSpec; value: unknown }[] = [];
  for (const spec of RUNTIME_SETTINGS) {
    const text = raw[spec.envKey];
    if (text === undefined || text === '') continue;
    const value = coerce(spec, text);
    if (value === spec.default) continue;
    if (!Value.Check(spec.schema, value)) {
      result.invalid.push({
        envKey: spec.envKey,
        message: spec.secret ? 'invalid value' : `invalid value "${text}"`,
      });
      continue;
    }
    candidates.push({ spec, value });
  }
  if (candidates.length === 0) return result;

  const existing = new Set(
    (
      await db
        .select({ key: settings.key })
        .from(settings)
        .where(
          inArray(
            settings.key,
            candidates.map((c) => c.spec.key),
          ),
        )
    ).map((row) => row.key),
  );
  for (const { spec, value } of candidates) {
    if (existing.has(spec.key)) {
      result.kept.push(spec.envKey);
      continue;
    }
    const stored = spec.secret
      ? { $encrypted: encrypt(keys, JSON.stringify(value), aad('settings', 'value', spec.key)) }
      : value;
    await db.insert(settings).values({ key: spec.key, value: stored });
    result.imported.push(spec.envKey);
  }
  log.info(
    { imported: result.imported, kept: result.kept, invalid: result.invalid.length },
    'legacy configuration imported into platform settings',
  );
  return result;
}

/** Opens the system database of `config` and imports `raw` (the parsed old `mjolnir.config`). */
export async function importLegacyConfig(options: {
  config: MjolnirConfig;
  raw: Record<string, string>;
  keys: KeyProvider;
  log: Logger;
}): Promise<LegacyImportResult> {
  const pools = createSystemPools({ config: options.config, service: 'cli', log: options.log });
  try {
    return await pools.primary.db.transaction((tx) =>
      importLegacySettings(tx, options.raw, options.keys, options.log),
    );
  } finally {
    await pools.primary.close();
    await pools.replica?.close();
  }
}
