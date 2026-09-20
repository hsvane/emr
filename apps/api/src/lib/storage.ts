/**
 * Tenant-prefixed storage (spec §11.5). `ctx.storage` wraps the process-wide driver so that every
 * key a module writes or reads lives under `t/<tenantId>/`; callers never build the prefix and
 * cannot reach another tenant's objects through it.
 */
import type { Readable } from 'node:stream';

import {
  assertKey,
  type PutOptions,
  type SignedUrlOptions,
  type StorageDriver,
  type StoredObject,
} from '@mjolnir/storage';

export interface TenantStorage {
  readonly kind: StorageDriver['kind'];
  /** Storage key with the tenant prefix applied; what the `files` table stores. */
  keyFor(relativeKey: string): string;
  put(relativeKey: string, body: Readable | Buffer, options: PutOptions): Promise<void>;
  get(relativeKey: string): Promise<StoredObject>;
  delete(relativeKey: string): Promise<void>;
  exists(relativeKey: string): Promise<boolean>;
  /** Pre-signed URL from the driver, or `null` when the API must serve the object itself. */
  signedUrl(relativeKey: string, options: SignedUrlOptions): Promise<string | null>;
}

export function tenantPrefix(tenantId: string): string {
  return `t/${tenantId}/`;
}

export function createTenantStorage(driver: StorageDriver, tenantId: string): TenantStorage {
  const prefix = tenantPrefix(tenantId);
  const full = (relativeKey: string) => {
    assertKey(relativeKey);
    return `${prefix}${relativeKey}`;
  };
  return {
    kind: driver.kind,
    keyFor: full,
    put: (key, body, options) => driver.put(full(key), body, options),
    get: (key) => driver.get(full(key)),
    delete: (key) => driver.delete(full(key)),
    exists: (key) => driver.exists(full(key)),
    signedUrl: (key, options) => driver.signedUrl(full(key), options),
  };
}

/** Strips the tenant prefix from a stored key; `null` when the key belongs to another tenant. */
export function relativeKey(tenantId: string, storageKey: string): string | null {
  const prefix = tenantPrefix(tenantId);
  return storageKey.startsWith(prefix) ? storageKey.slice(prefix.length) : null;
}
