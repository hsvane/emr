/**
 * Read side of the tenant registry (spec §6.2): the `tenants` table of the system database. The
 * connection strings are stored encrypted with an AAD bound to the row (spec §14.4).
 */
import { eq } from 'drizzle-orm';

import { type KeyProvider, aad, decrypt, encrypt, isCurrent } from '@mjolnir/crypto';
import type { TenantStatus } from '@mjolnir/schemas';

import { tenants } from '../schema/platform/tenants.js';
import type { Db } from '../types.js';

export interface TenantRecord {
  id: string;
  slug: string;
  name: string;
  status: TenantStatus;
  dbMode: 'managed' | 'external';
  schemaVersion: number;
  defaultLocale: string;
  isSystem: boolean;
}

export type TenantRow = typeof tenants.$inferSelect;

export function toTenantRecord(row: TenantRow): TenantRecord {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    status: row.status,
    dbMode: row.dbMode,
    schemaVersion: row.schemaVersion,
    defaultLocale: row.defaultLocale,
    isSystem: row.isSystem,
  };
}

export function encryptDbUrl(keys: KeyProvider, tenantId: string, url: string): string {
  return encrypt(keys, url, aad('tenants', 'db_url_enc', tenantId));
}

export function encryptReadonlyDbUrl(keys: KeyProvider, tenantId: string, url: string): string {
  return encrypt(keys, url, aad('tenants', 'db_readonly_url_enc', tenantId));
}

export interface TenantDbUrls {
  url: string;
  readonlyUrl: string | null;
}

/** Decrypts a tenant's connection strings; `null` when the row has none (system tenant in single mode). */
export function decryptDbUrls(keys: KeyProvider, row: TenantRow): TenantDbUrls | null {
  if (!row.dbUrlEnc) return null;
  return {
    url: decrypt(keys, row.dbUrlEnc, aad('tenants', 'db_url_enc', row.id)),
    readonlyUrl: row.dbReadonlyUrlEnc
      ? decrypt(keys, row.dbReadonlyUrlEnc, aad('tenants', 'db_readonly_url_enc', row.id))
      : null,
  };
}

export interface RotatedDbUrls {
  dbUrlEnc?: string;
  dbReadonlyUrlEnc?: string;
}

/**
 * Re-encrypts a tenant's stored DSNs that are still on a retired key (spec §14.4's key rotation).
 * The two columns are checked independently since a prior partial rotation can leave them on
 * different kids. Returns `null` when both are already current or the row has no DSNs at all.
 */
export function rotateDbUrls(keys: KeyProvider, row: TenantRow): RotatedDbUrls | null {
  const patch: RotatedDbUrls = {};
  if (row.dbUrlEnc && !isCurrent(keys, row.dbUrlEnc)) {
    const url = decrypt(keys, row.dbUrlEnc, aad('tenants', 'db_url_enc', row.id));
    patch.dbUrlEnc = encryptDbUrl(keys, row.id, url);
  }
  if (row.dbReadonlyUrlEnc && !isCurrent(keys, row.dbReadonlyUrlEnc)) {
    const url = decrypt(keys, row.dbReadonlyUrlEnc, aad('tenants', 'db_readonly_url_enc', row.id));
    patch.dbReadonlyUrlEnc = encryptReadonlyDbUrl(keys, row.id, url);
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

export async function findTenantById(db: Db, id: string): Promise<TenantRow | null> {
  const [row] = await db.select().from(tenants).where(eq(tenants.id, id)).limit(1);
  return row ?? null;
}

export async function findTenantBySlug(db: Db, slug: string): Promise<TenantRow | null> {
  const [row] = await db.select().from(tenants).where(eq(tenants.slug, slug)).limit(1);
  return row ?? null;
}

export async function findSystemTenant(db: Db): Promise<TenantRow | null> {
  const [row] = await db.select().from(tenants).where(eq(tenants.isSystem, true)).limit(1);
  return row ?? null;
}

export async function listTenants(db: Db): Promise<TenantRow[]> {
  return db.select().from(tenants).orderBy(tenants.createdAt);
}
