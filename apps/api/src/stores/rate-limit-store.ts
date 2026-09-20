/**
 * `RateLimitStore` (spec §12.2, §12.4): fixed-window counters. In-memory per process, `sql`
 * over `rate_limits` in the system database and `redis` with `INCR` + `PEXPIRE`.
 * `@fastify/rate-limit` consumes it through the adapter in `plugins/rate-limit.ts`.
 */
import { eq, lt, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';

import type { Db, RequestDb } from '@mjolnir/db';
import { rateLimits } from '@mjolnir/db/schema/platform';
import { upsert } from '@mjolnir/db/sql';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
}

export interface RateLimitStore {
  hit(key: string, windowMs: number, max: number): Promise<RateLimitResult>;
  close(): Promise<void>;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export function createMemoryRateLimitStore(now: () => number = Date.now): RateLimitStore {
  const buckets = new Map<string, Bucket>();
  const sweep = () => {
    const at = now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= at) buckets.delete(key);
    }
  };
  const timer = setInterval(sweep, 60_000);
  timer.unref();

  return {
    async hit(key, windowMs, max) {
      const at = now();
      let bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= at) {
        bucket = { count: 0, resetAt: at + windowMs };
        buckets.set(key, bucket);
      }
      bucket.count += 1;
      return {
        allowed: bucket.count <= max,
        remaining: Math.max(0, max - bucket.count),
        resetAt: new Date(bucket.resetAt),
      };
    },
    async close() {
      clearInterval(timer);
      buckets.clear();
    },
  };
}

/**
 * `sql` implementation over `rate_limits`. A hit is one upsert that either starts a new window
 * or increments the current one, followed by a read of the row; both on the primary because
 * the counter must be exact within the window.
 */
export function createSqlRateLimitStore(system: RequestDb, now: () => number = Date.now): RateLimitStore {
  const write = (): Db => system.write;
  return {
    async hit(key, windowMs, max) {
      const at = now();
      const windowStart = new Date(at);
      const boundary = new Date(at - windowMs);
      await upsert(write().insert(rateLimits).values({ key, count: 1, windowStart }), {
        target: [rateLimits.key],
        set: {
          // Reset when the stored window has ended, otherwise increment.
          count: sql`case when ${rateLimits.windowStart} <= ${boundary} then 1 else ${rateLimits.count} + 1 end`,
          windowStart: sql`case when ${rateLimits.windowStart} <= ${boundary} then ${windowStart} else ${rateLimits.windowStart} end`,
        },
      });
      const [row] = await system.primary
        .select({ count: rateLimits.count, windowStart: rateLimits.windowStart })
        .from(rateLimits)
        .where(eq(rateLimits.key, key))
        .limit(1);
      const count = row?.count ?? 1;
      const resetAt = new Date((row?.windowStart.getTime() ?? at) + windowMs);
      return { allowed: count <= max, remaining: Math.max(0, max - count), resetAt };
    },
    async close() {},
  };
}

/** Removes windows that ended before `olderThan`; the `cache.cleanup` cron runs it. */
export async function cleanupExpiredRateLimits(db: Db, olderThan: Date): Promise<number> {
  const result = await db.delete(rateLimits).where(lt(rateLimits.windowStart, olderThan));
  const count = (result as { rowCount?: number | null }).rowCount;
  return typeof count === 'number' ? count : 0;
}

/** `redis` implementation: `INCR` and set the expiry on the first hit of the window. */
export function createRedisRateLimitStore(redis: Redis, prefix: string): RateLimitStore {
  const ns = `${prefix}:ratelimit:`;
  return {
    async hit(key, windowMs, max) {
      const full = ns + key;
      const results = await redis.multi().incr(full).pttl(full).exec();
      const count = Number(results?.[0]?.[1] ?? 1);
      let ttl = Number(results?.[1]?.[1] ?? -1);
      if (ttl < 0) {
        await redis.pexpire(full, windowMs);
        ttl = windowMs;
      }
      return {
        allowed: count <= max,
        remaining: Math.max(0, max - count),
        resetAt: new Date(Date.now() + ttl),
      };
    },
    async close() {},
  };
}
