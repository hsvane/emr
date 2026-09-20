/**
 * Settings service (spec §11.4). Values live in the `settings` table of each database; secrets
 * are encrypted with `packages/crypto` (AAD `settings|value|<key>`) and only decrypted here.
 * `ctx.settings` is the per-request view; reads are cached 30 s per tenant and every write
 * drops the cached entry.
 */
import type { TSchema } from '@sinclair/typebox';
import { Value, ValueErrorType } from '@sinclair/typebox/value';
import { eq } from 'drizzle-orm';

import { aad, decrypt, encrypt, type KeyProvider } from '@mjolnir/crypto';
import type { Db } from '@mjolnir/db';
import { settings } from '@mjolnir/db/schema/tenant';
import { getSetting, type SettingDefinition } from '@mjolnir/schemas';

import './formats.js';
import type { FieldError } from './problem.js';
import { type CacheStore, tenantCachePrefix } from '../stores/cache-store.js';

export const SETTINGS_CACHE_SECONDS = 30;
export const SETTINGS_TABLE = 'settings';
export const SETTINGS_COLUMN = 'value';
/** What the API returns for a configured secret (spec §11.4). */
export const SECRET_MASK = '********';
/** What the audit log records for a secret value. */
export const REDACTED = '[redacted]';

/** Settings are read through the raw store, so the key carries the tenant prefix itself (spec §12.2). */
export const settingCacheKey = (tenantId: string, key: string) =>
  `${tenantCachePrefix(tenantId)}setting:${key}`;

export function definitionOf(key: string): SettingDefinition {
  const definition = getSetting(key);
  if (!definition) throw new Error(`unknown setting "${key}"`);
  return definition;
}

/** Secrets are stored as `{ $encrypted: '<ciphertext>' }` so plain JSON never holds them. */
interface EncryptedValue {
  $encrypted: string;
}

function isEncrypted(value: unknown): value is EncryptedValue {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as EncryptedValue).$encrypted === 'string'
  );
}

export function encodeStoredValue(
  definition: SettingDefinition,
  value: unknown,
  keys: KeyProvider | null,
): unknown {
  if (!definition.secret || value === null || value === undefined) return value;
  if (!keys) throw new Error(`no key provider to store secret setting "${definition.key}"`);
  const plaintext = JSON.stringify(value);
  return {
    $encrypted: encrypt(keys, plaintext, aad(SETTINGS_TABLE, SETTINGS_COLUMN, definition.key)),
  } satisfies EncryptedValue;
}

export function decodeStoredValue(
  definition: SettingDefinition,
  stored: unknown,
  keys: KeyProvider | null,
): unknown {
  if (!isEncrypted(stored)) return stored;
  if (!keys) throw new Error(`no key provider to read secret setting "${definition.key}"`);
  return JSON.parse(
    decrypt(keys, stored.$encrypted, aad(SETTINGS_TABLE, SETTINGS_COLUMN, definition.key)),
  ) as unknown;
}

export interface StoredSetting {
  value: unknown;
  updatedBy: string | null;
  updatedAt: Date | null;
}

/** The stored value of a setting (decrypted), or its registry default when the row is missing. */
export async function readSetting<T = unknown>(
  db: Db,
  key: string,
  keys: KeyProvider | null = null,
): Promise<T> {
  const definition = definitionOf(key);
  const [row] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, key))
    .limit(1);
  if (!row) return definition.default as T;
  return decodeStoredValue(definition, row.value, keys) as T;
}

/** Inserts or updates the row of `definition` with an already encoded value. */
export async function upsertSetting(
  db: Db,
  definition: SettingDefinition,
  encoded: unknown,
  actorId: string | null,
  at: Date,
): Promise<void> {
  const [existing] = await db
    .select({ key: settings.key })
    .from(settings)
    .where(eq(settings.key, definition.key))
    .limit(1);
  if (existing) {
    await db
      .update(settings)
      .set({ value: encoded, updatedBy: actorId, updatedAt: at })
      .where(eq(settings.key, definition.key));
  } else {
    await db
      .insert(settings)
      .values({ key: definition.key, value: encoded, updatedBy: actorId, updatedAt: at });
  }
}

/** Removes the stored row so the key reads its default again. */
export async function deleteSetting(db: Db, key: string): Promise<void> {
  await db.delete(settings).where(eq(settings.key, key));
}

/** Every stored row, decrypted, keyed by setting key. */
export async function readAllSettings(
  db: Db,
  keys: KeyProvider | null,
): Promise<Map<string, StoredSetting>> {
  const rows = await db.select().from(settings);
  const out = new Map<string, StoredSetting>();
  for (const row of rows) {
    const definition = getSetting(row.key);
    if (!definition) continue; // a key removed from the registry; ignored until contracted
    out.set(row.key, {
      value: decodeStoredValue(definition, row.value, keys),
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt,
    });
  }
  return out;
}

export interface SettingsReader {
  /** Decrypted value (or default), cached per tenant for 30 s. */
  get<T = unknown>(key: string): Promise<T>;
  /** Drops the cached entry of `key` (or of every key). */
  invalidate(key?: string): Promise<void>;
}

export interface SettingsReaderOptions {
  db: Db;
  keys: KeyProvider | null;
  cache: CacheStore;
  tenantId: string;
}

export function createSettingsReader(options: SettingsReaderOptions): SettingsReader {
  const { db, keys, cache, tenantId } = options;
  return {
    async get<T>(key: string): Promise<T> {
      return cache.getOrSet(settingCacheKey(tenantId, key), SETTINGS_CACHE_SECONDS, () =>
        readSetting<T>(db, key, keys),
      );
    },
    async invalidate(key) {
      if (key) await cache.delete(settingCacheKey(tenantId, key));
      else await cache.deletePrefix(settingCacheKey(tenantId, ''));
    },
  };
}

export type ValidationFailure = FieldError;

/** Checks `value` against the declared schema; returns the first failures in Ajv-like form. */
/** TypeBox error type → Ajv keyword, so settings errors localize like route validation. */
const KEYWORDS: Partial<Record<ValueErrorType, { code: string; param?: string }>> = {
  [ValueErrorType.StringMinLength]: { code: 'minLength', param: 'minLength' },
  [ValueErrorType.StringMaxLength]: { code: 'maxLength', param: 'maxLength' },
  [ValueErrorType.StringPattern]: { code: 'pattern', param: 'pattern' },
  [ValueErrorType.StringFormat]: { code: 'format', param: 'format' },
  [ValueErrorType.IntegerMinimum]: { code: 'minimum', param: 'minimum' },
  [ValueErrorType.IntegerMaximum]: { code: 'maximum', param: 'maximum' },
  [ValueErrorType.NumberMinimum]: { code: 'minimum', param: 'minimum' },
  [ValueErrorType.NumberMaximum]: { code: 'maximum', param: 'maximum' },
  [ValueErrorType.IntegerExclusiveMinimum]: { code: 'exclusiveMinimum', param: 'exclusiveMinimum' },
  [ValueErrorType.IntegerExclusiveMaximum]: { code: 'exclusiveMaximum', param: 'exclusiveMaximum' },
  [ValueErrorType.NumberExclusiveMinimum]: { code: 'exclusiveMinimum', param: 'exclusiveMinimum' },
  [ValueErrorType.NumberExclusiveMaximum]: { code: 'exclusiveMaximum', param: 'exclusiveMaximum' },
  [ValueErrorType.ArrayMinItems]: { code: 'minItems', param: 'minItems' },
  [ValueErrorType.ArrayMaxItems]: { code: 'maxItems', param: 'maxItems' },
  [ValueErrorType.ArrayUniqueItems]: { code: 'uniqueItems' },
  [ValueErrorType.ObjectRequiredProperty]: { code: 'required' },
  [ValueErrorType.ObjectAdditionalProperties]: { code: 'additionalProperties' },
  [ValueErrorType.ObjectMinProperties]: { code: 'minProperties', param: 'minProperties' },
  [ValueErrorType.ObjectMaxProperties]: { code: 'maxProperties', param: 'maxProperties' },
  [ValueErrorType.Union]: { code: 'enum' },
  [ValueErrorType.Literal]: { code: 'const', param: 'const' },
  [ValueErrorType.String]: { code: 'type' },
  [ValueErrorType.Number]: { code: 'type' },
  [ValueErrorType.Integer]: { code: 'type' },
  [ValueErrorType.Boolean]: { code: 'type' },
  [ValueErrorType.Array]: { code: 'type' },
  [ValueErrorType.Object]: { code: 'type' },
  [ValueErrorType.Null]: { code: 'type' },
};

const TYPE_NAMES: Partial<Record<ValueErrorType, string>> = {
  [ValueErrorType.String]: 'string',
  [ValueErrorType.Number]: 'number',
  [ValueErrorType.Integer]: 'integer',
  [ValueErrorType.Boolean]: 'boolean',
  [ValueErrorType.Array]: 'array',
  [ValueErrorType.Object]: 'object',
  [ValueErrorType.Null]: 'null',
};

/** Literal options of a union schema, for the `enum` message. */
function unionOptions(schema: TSchema): string | undefined {
  const branches = (schema as { anyOf?: TSchema[] }).anyOf;
  if (!branches) return undefined;
  const options = branches.map((branch) => (branch as { const?: unknown }).const);
  return options.every((option) => option !== undefined) ? options.map(String).join(', ') : undefined;
}

export function validateSettingValue(
  definition: SettingDefinition,
  value: unknown,
): ValidationFailure[] {
  return validateAgainst(definition.schema, value, '/body/value');
}

/**
 * Checks `value` against `schema` and returns the first failures in Ajv-like form, with
 * `prefix` in front of every path (`/body/value`, `/body/params`). Shared by settings and
 * task parameters so both localize like route validation.
 */
export function validateAgainst(schema: TSchema, value: unknown, prefix: string): FieldError[] {
  const errors: FieldError[] = [];
  for (const error of Value.Errors(schema, value)) {
    const keyword = KEYWORDS[error.type] ?? { code: 'invalid' };
    const params: Record<string, string | number> = {};
    const errorSchema = error.schema as Record<string, unknown>;
    const limit = keyword.param ? errorSchema[keyword.param] : undefined;
    if (typeof limit === 'string' || typeof limit === 'number') {
      params.limit = limit;
      params[keyword.param ?? 'limit'] = limit;
      if (keyword.code === 'const') params.allowedValue = limit;
    }
    const typeName = TYPE_NAMES[error.type];
    if (typeName) params.type = typeName;
    const allowed = keyword.code === 'enum' ? unionOptions(error.schema) : undefined;
    if (allowed) params.allowedValues = allowed;
    errors.push({
      path: `${prefix}${error.path}`,
      code: keyword.code,
      message: error.message,
      params,
    });
    if (errors.length >= 5) break;
  }
  return errors;
}

/** Masks a secret for API responses: `null` stays `null`, anything else becomes the mask. */
export function maskValue(definition: SettingDefinition, value: unknown): unknown {
  if (!definition.secret) return value;
  return value === null || value === undefined ? null : SECRET_MASK;
}
