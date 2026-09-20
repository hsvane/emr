/**
 * `CacheStore` (spec §12.2, §12.3). Three implementations share the interface: in-memory
 * (single process, tests), `sql` over `cache_entries` in the system database and `redis`.
 * `prefixedCacheStore` is the `ctx` wrapper that confines a tenant to `mj:<tenantId>:`.
 */
import { eq, like, lt } from 'drizzle-orm';
import type { Redis } from 'ioredis';

import type { Db, RequestDb } from '@mjolnir/db';
import { cacheEntries } from '@mjolnir/db/schema/platform';
import { upsert } from '@mjolnir/db/sql';

export interface CacheStore {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  delete(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<void>;
  getOrSet<T>(key: string, ttlSeconds: number, fn: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

interface Entry {
  value: unknown;
  expiresAt: number;
}

export interface MemoryCacheOptions {
  /** Upper bound on entries; the oldest are evicted first. */
  maxEntries?: number;
  now?: () => number;
}

/** `getOrSet` in terms of `get` and `set`; every implementation shares it. */
function withGetOrSet(store: Omit<CacheStore, 'getOrSet'>): CacheStore {
  return {
    ...store,
    async getOrSet<T>(key: string, ttlSeconds: number, fn: () => Promise<T>): Promise<T> {
      const cached = await store.get<T>(key);
      if (cached !== null) return cached;
      const value = await fn();
      await store.set(key, value, ttlSeconds);
      return value;
    },
  };
}

export function createMemoryCacheStore(options: MemoryCacheOptions = {}): CacheStore {
  const maxEntries = options.maxEntries ?? 10_000;
  const now = options.now ?? Date.now;
  const entries = new Map<string, Entry>();

  const sweep = () => {
    const at = now();
    for (const [key, entry] of entries) {
      if (entry.expiresAt <= at) entries.delete(key);
    }
  };
  const timer = setInterval(sweep, 60_000);
  timer.unref();

  return withGetOrSet({
    async get<T>(key: string): Promise<T | null> {
      const entry = entries.get(key);
      if (!entry) return null;
      if (entry.expiresAt <= now()) {
        entries.delete(key);
        return null;
      }
      return entry.value as T;
    },
    async set(key, value, ttlSeconds) {
      entries.delete(key);
      if (ttlSeconds <= 0) return;
      entries.set(key, { value, expiresAt: now() + ttlSeconds * 1000 });
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
    async delete(key) {
      entries.delete(key);
    },
    async deletePrefix(prefix) {
      for (const key of entries.keys()) {
        if (key.startsWith(prefix)) entries.delete(key);
      }
    },
    async close() {
      clearInterval(timer);
      entries.clear();
    },
  });
}

/** `LIKE` pattern matching every key under `prefix` literally (`%` and `_` escaped). */
function prefixPattern(prefix: string): string {
  return `${prefix.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
}

/** `sql` implementation over `cache_entries` (spec §12.1); values are JSON in the bytes column. */
export function createSqlCacheStore(system: RequestDb, now: () => number = Date.now): CacheStore {
  const write = (): Db => system.write;
  return withGetOrSet({
    async get<T>(key: string): Promise<T | null> {
      // Cache reads follow writes of the same process immediately (settings invalidation), so
      // they go to the primary like the writes do.
      const [row] = await system.primary
        .select({ value: cacheEntries.value, expiresAt: cacheEntries.expiresAt })
        .from(cacheEntries)
        .where(eq(cacheEntries.key, key))
        .limit(1);
      if (!row) return null;
      if (row.expiresAt.getTime() <= now()) {
        await write().delete(cacheEntries).where(eq(cacheEntries.key, key));
        return null;
      }
      return JSON.parse(Buffer.from(row.value).toString('utf8')) as T;
    },
    async set(key, value, ttlSeconds) {
      if (ttlSeconds <= 0) {
        await write().delete(cacheEntries).where(eq(cacheEntries.key, key));
        return;
      }
      const encoded = Buffer.from(JSON.stringify(value), 'utf8');
      const expiresAt = new Date(now() + ttlSeconds * 1000);
      await upsert(write().insert(cacheEntries).values({ key, value: encoded, expiresAt }), {
        target: [cacheEntries.key],
        set: { value: encoded, expiresAt },
      });
    },
    async delete(key) {
      await write().delete(cacheEntries).where(eq(cacheEntries.key, key));
    },
    async deletePrefix(prefix) {
      await write()
        .delete(cacheEntries)
        .where(like(cacheEntries.key, prefixPattern(prefix)));
    },
    async close() {},
  });
}

/** Removes expired rows; the platform cron `cache.cleanup` runs it hourly on the `sql` backend. */
export async function cleanupExpiredCache(db: Db, now = new Date()): Promise<number> {
  const result = await db.delete(cacheEntries).where(lt(cacheEntries.expiresAt, now));
  const count = (result as { rowCount?: number | null }).rowCount;
  return typeof count === 'number' ? count : 0;
}

/** Escapes the glob metacharacters of `SCAN MATCH` so a prefix matches literally. */
function escapeGlob(value: string): string {
  return value.replace(/[*?[\]\\]/g, (c) => `\\${c}`);
}

/** `redis` implementation; keys are namespaced under `<prefix>:cache:`. */
export function createRedisCacheStore(redis: Redis, prefix: string): CacheStore {
  const ns = `${prefix}:cache:`;
  const scanDelete = async (pattern: string) => {
    let cursor = '0';
    do {
      const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 500);
      cursor = next;
      if (keys.length > 0) await redis.del(...keys);
    } while (cursor !== '0');
  };
  return withGetOrSet({
    async get<T>(key: string): Promise<T | null> {
      const raw = await redis.get(ns + key);
      return raw === null ? null : (JSON.parse(raw) as T);
    },
    async set(key, value, ttlSeconds) {
      if (ttlSeconds <= 0) {
        await redis.del(ns + key);
        return;
      }
      await redis.set(ns + key, JSON.stringify(value), 'PX', Math.ceil(ttlSeconds * 1000));
    },
    async delete(key) {
      await redis.del(ns + key);
    },
    async deletePrefix(prefix) {
      await scanDelete(`${ns}${escapeGlob(prefix)}*`);
    },
    async close() {},
  });
}

/** The `ctx` view of the cache: every key confined to `prefix` (spec §12.2). */
export function prefixedCacheStore(store: CacheStore, prefix: string): CacheStore {
  return withGetOrSet({
    get: (key) => store.get(prefix + key),
    set: (key, value, ttl) => store.set(prefix + key, value, ttl),
    delete: (key) => store.delete(prefix + key),
    deletePrefix: (sub) => store.deletePrefix(prefix + sub),
    // The wrapper does not own the underlying store.
    close: async () => {},
  });
}

/** `mj:<tenantId>:` (spec §12.2). */
export function tenantCachePrefix(tenantId: string): string {
  return `mj:${tenantId}:`;
}

export const PLATFORM_CACHE_PREFIX = 'mj:platform:';

