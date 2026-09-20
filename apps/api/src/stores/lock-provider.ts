/**
 * `LockProvider` (spec §12.1): a lease with a TTL that one process at a time may hold. Used
 * by the scheduler tick and the catch-up routines. `withLock` returns `undefined` when the
 * lock is held elsewhere; the lease is released in `finally` and expires by itself if the
 * holder dies.
 */
import { randomUUID } from 'node:crypto';

import { and, eq, lte } from 'drizzle-orm';
import type { Redis } from 'ioredis';

import type { Db, RequestDb } from '@mjolnir/db';
import { locks } from '@mjolnir/db/schema/platform';

export interface LockProvider {
  withLock<T>(name: string, ttlMs: number, fn: () => Promise<T>): Promise<T | undefined>;
  close(): Promise<void>;
}

interface Lease {
  release(): Promise<void>;
}

/** Builds the `withLock` wrapper over an `acquire` that returns a lease or `null`. */
function provider(
  acquire: (name: string, ttlMs: number, owner: string) => Promise<Lease | null>,
  close: () => Promise<void> = async () => {},
): LockProvider {
  return {
    async withLock(name, ttlMs, fn) {
      const lease = await acquire(name, ttlMs, randomUUID());
      if (!lease) return undefined;
      try {
        return await fn();
      } finally {
        await lease.release();
      }
    },
    close,
  };
}

export function createMemoryLockProvider(now: () => number = Date.now): LockProvider {
  const held = new Map<string, { owner: string; expiresAt: number }>();
  return provider(async (name, ttlMs, owner) => {
    const current = held.get(name);
    if (current && current.expiresAt > now()) return null;
    held.set(name, { owner, expiresAt: now() + ttlMs });
    return {
      async release() {
        if (held.get(name)?.owner === owner) held.delete(name);
      },
    };
  });
}

/**
 * `sql` implementation over `locks`: an insert wins when the row is absent, otherwise an
 * update wins only when the stored lease has expired (`rowCount` 1). Both are single
 * statements, so two processes cannot both succeed.
 */
export function createSqlLockProvider(system: RequestDb, now: () => number = Date.now): LockProvider {
  const write = (): Db => system.write;
  const affected = (result: unknown) => (result as { rowCount?: number | null }).rowCount ?? 0;

  return provider(async (name, ttlMs, owner) => {
    const at = new Date(now());
    const expiresAt = new Date(at.getTime() + ttlMs);
    let acquired = false;
    try {
      await write().insert(locks).values({ name, owner, expiresAt });
      acquired = true;
    } catch {
      // The row exists: try to take over an expired lease.
      const result = await write()
        .update(locks)
        .set({ owner, expiresAt })
        .where(and(eq(locks.name, name), lte(locks.expiresAt, at)));
      acquired = affected(result) === 1;
    }
    if (!acquired) return null;
    return {
      async release() {
        await write()
          .delete(locks)
          .where(and(eq(locks.name, name), eq(locks.owner, owner)));
      },
    };
  });
}

/** `redis` implementation: `SET NX PX`, released with a compare-and-delete script. */
export function createRedisLockProvider(redis: Redis, prefix: string): LockProvider {
  const ns = `${prefix}:lock:`;
  const RELEASE =
    'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';
  return provider(async (name, ttlMs, owner) => {
    const ok = await redis.set(ns + name, owner, 'PX', ttlMs, 'NX');
    if (ok !== 'OK') return null;
    return {
      async release() {
        await redis.eval(RELEASE, 1, ns + name, owner);
      },
    };
  });
}
