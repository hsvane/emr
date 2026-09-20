/**
 * `RateLimitStore` (spec §12.2, §12.4): fixed-window counters. The in-memory implementation
 * is per process; Stage 5 adds the `redis` and `sql` ones. `@fastify/rate-limit` consumes it
 * through the adapter in `plugins/rate-limit.ts`.
 */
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
