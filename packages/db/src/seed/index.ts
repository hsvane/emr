/**
 * Idempotent seed (spec §5.5 step 11, §8.2): system tenant row, seeded roles with their
 * permission catalog rows, default values of the settings registry and the first owner user
 * when none exists. Every step is insert-if-missing so the command can run after each deploy.
 */
import { count, eq, inArray } from 'drizzle-orm';
import type { Logger } from 'pino';

import type { MjolnirConfig } from '@mjolnir/config';
import { type KeyProvider, hashPassword, randomToken } from '@mjolnir/crypto';
import { RUNTIME_SETTINGS, allSettings } from '@mjolnir/schemas';

import { createSystemPools } from '../client.js';
import { newId } from '../ids.js';
import { seedEmrDemo } from './emr-demo.js';
import { seedEmrReference } from './emr.js';
import { seedRoles } from './roles.js';
import { REQUIRED_TENANT_SCHEMA_VERSION } from '../migrate/index.js';
import { tenants } from '../schema/platform/tenants.js';
import { roles, userRoles } from '../schema/tenant/roles.js';
import { settings } from '../schema/tenant/settings.js';
import { users } from '../schema/tenant/users.js';
import { encryptDbUrl, findSystemTenant } from '../tenant/registry.js';
import type { Db } from '../types.js';

export { seedRoles };

export const SYSTEM_TENANT_SLUG = 'admin';

export type SeedConfig = Pick<
  MjolnirConfig,
  | 'DB_DRIVER'
  | 'DB_URL'
  | 'DB_POOL_MIN'
  | 'DB_POOL_MAX'
  | 'DB_SSL'
  | 'DB_LOG_QUERIES'
  | 'DB_READONLY_URL'
  | 'DB_READONLY_POOL_MAX'
  | 'APP_NAME'
  | 'APP_DEFAULT_LOCALE'
  | 'APP_OWNER_EMAIL'
>;

export interface SeedOptions {
  config: SeedConfig;
  keys: KeyProvider;
  log: Logger;
  service?: string;
}

export interface SeedResult {
  tenantId: string;
  rolesCreated: string[];
  settingsCreated: string[];
  /** Present only on the run that created the first owner; the password is shown once. */
  ownerCreated: { email: string; password: string } | null;
}

async function seedSystemTenant(db: Db, options: SeedOptions): Promise<string> {
  const existing = await findSystemTenant(db);
  if (existing) return existing.id;
  const id = newId();
  await db.insert(tenants).values({
    id,
    slug: SYSTEM_TENANT_SLUG,
    name: options.config.APP_NAME,
    status: 'active',
    dbMode: 'managed',
    dbUrlEnc: encryptDbUrl(options.keys, id, options.config.DB_URL),
    dbReadonlyUrlEnc: null,
    schemaVersion: REQUIRED_TENANT_SCHEMA_VERSION,
    defaultLocale: options.config.APP_DEFAULT_LOCALE,
    isSystem: true,
  });
  options.log.info({ tenantId: id }, 'system tenant created');
  return id;
}


/**
 * Stores the registry default of every non-secret setting that has no row yet. A `null`
 * default means "unset": no row is written and readers fall back to the registry. `overrides`
 * replace the registry default of a key on first seed (the tenant locale, spec §15.1). The
 * platform configuration keys (`RUNTIME_SETTINGS`, spec §5.3) are never seeded: without a row the
 * registry default applies, and a row always means an operator chose the value.
 */
export async function seedSettings(
  db: Db,
  log: Logger,
  {
    includePlatform,
    overrides = {},
  }: { includePlatform: boolean; overrides?: Record<string, unknown> },
): Promise<string[]> {
  const runtime = new Set(RUNTIME_SETTINGS.map((spec) => spec.key));
  const wanted = allSettings().filter(
    (setting) =>
      !runtime.has(setting.key) &&
      !setting.secret &&
      setting.default !== null &&
      setting.default !== undefined &&
      (includePlatform || setting.scope === 'tenant'),
  );
  if (wanted.length === 0) return [];
  const existing = new Set(
    (
      await db
        .select({ key: settings.key })
        .from(settings)
        .where(
          inArray(
            settings.key,
            wanted.map((setting) => setting.key),
          ),
        )
    ).map((row) => row.key),
  );
  const missing = wanted.filter((setting) => !existing.has(setting.key));
  if (missing.length > 0) {
    await db.insert(settings).values(
      missing.map((setting) => ({
        key: setting.key,
        value: setting.key in overrides ? overrides[setting.key] : setting.default,
      })),
    );
    log.info({ count: missing.length }, 'settings defaults stored');
  }
  return missing.map((setting) => setting.key);
}

async function seedFirstOwner(
  db: Db,
  options: { email: string; locale: string; log: Logger },
): Promise<{ email: string; password: string } | null> {
  const [row] = await db.select({ total: count() }).from(users);
  if ((row?.total ?? 0) > 0) return null;
  const [owner] = await db.select({ id: roles.id }).from(roles).where(eq(roles.key, 'owner'));
  if (!owner) throw new Error('owner role missing; seed roles first');

  const email = options.email.toLowerCase();
  const password = randomToken(18);
  const userId = newId();
  await db.insert(users).values({
    id: userId,
    email,
    emailVerifiedAt: new Date(),
    passwordHash: await hashPassword(password),
    name: 'Owner',
    locale: options.locale,
    timezone: null,
    status: 'active',
    lastLoginAt: null,
  });
  await db.insert(userRoles).values({ userId, roleId: owner.id });
  options.log.info({ userId, email }, 'first owner created');
  return { email, password };
}

export interface SeedTenantOptions {
  log: Logger;
  /**
   * Email of the tenant's first owner; created only while the database has no users. Absent
   * when the owner arrives through an invitation instead (provisioning, spec §6.5 step 6).
   */
  ownerEmail?: string;
  locale: string;
}

/**
 * Seeds a freshly migrated tenant database (spec §6.5): roles, settings defaults and the first
 * owner. Provisioning and the test support call it; `ownerCreated` carries the one-time
 * password.
 */
export async function seedTenantDatabase(
  db: Db,
  options: SeedTenantOptions,
): Promise<Omit<SeedResult, 'tenantId'>> {
  const rolesCreated = await seedRoles(db, options.log, { includePlatform: false });
  const settingsCreated = await seedSettings(db, options.log, {
    includePlatform: false,
    overrides: { 'general.default_locale': options.locale },
  });
  await seedEmrReference(db, options.log);
  const ownerCreated = options.ownerEmail
    ? await seedFirstOwner(db, {
        email: options.ownerEmail,
        locale: options.locale,
        log: options.log,
      })
    : null;
  return { rolesCreated, settingsCreated, ownerCreated };
}

/**
 * Development demo (product SPEC §23) into the system database (single-tenant mode). Seeds the
 * reference data first, so it can run on a freshly migrated database.
 */
export async function seedDemo(options: SeedOptions): Promise<boolean> {
  const { config, log } = options;
  const pools = createSystemPools({ config, service: options.service ?? 'cli', log });
  try {
    return await pools.primary.db.transaction(async (tx) => {
      await seedEmrReference(tx, log);
      return seedEmrDemo(tx, log);
    });
  } finally {
    await pools.primary.close();
    await pools.replica?.close();
  }
}

/** Seeds the system database. Safe to run repeatedly; only missing rows are created. */
export async function seedSystem(options: SeedOptions): Promise<SeedResult> {
  const { config, log } = options;
  const pools = createSystemPools({ config, service: options.service ?? 'cli', log });
  try {
    return await pools.primary.db.transaction(async (tx) => {
      const tenantId = await seedSystemTenant(tx, options);
      const rolesCreated = await seedRoles(tx, log, { includePlatform: true });
      const settingsCreated = await seedSettings(tx, log, {
        includePlatform: true,
        overrides: { 'general.default_locale': config.APP_DEFAULT_LOCALE },
      });
      await seedEmrReference(tx, log);
      const ownerCreated = await seedFirstOwner(tx, {
        email: config.APP_OWNER_EMAIL,
        locale: config.APP_DEFAULT_LOCALE,
        log,
      });
      return { tenantId, rolesCreated, settingsCreated, ownerCreated };
    });
  } finally {
    await pools.primary.close();
    await pools.replica?.close();
  }
}
