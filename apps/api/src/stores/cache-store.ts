/**
 * `CacheStore` (spec §12.2, §12.3). The in-memory implementation serves single-process
 * deployments and tests; Stage 5 adds the `redis` and `sql` ones and the `ctx` wrapper that
 * prefixes keys with `mj:<tenantId>:`.
 */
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

  const store: CacheStore = {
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
    async getOrSet<T>(key: string, ttlSeconds: number, fn: () => Promise<T>): Promise<T> {
      const cached = await store.get<T>(key);
      if (cached !== null) return cached;
      const value = await fn();
      await store.set(key, value, ttlSeconds);
      return value;
    },
    async close() {
      clearInterval(timer);
      entries.clear();
    },
  };
  return store;
}
