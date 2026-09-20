/**
 * Fixed-window in-memory rate limiter. Enough for the per-IP protection of the client report
 * routes; the store-backed limiter of Stage 3 replaces it for authentication.
 */
export interface RateLimiterOptions {
  max: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(key: string): RateLimitResult;
  close(): void;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export function createMemoryRateLimiter(options: RateLimiterOptions): RateLimiter {
  const buckets = new Map<string, Bucket>();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key);
  }, options.windowMs);
  sweep.unref();

  return {
    check(key) {
      const now = Date.now();
      let bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        bucket = { count: 0, resetAt: now + options.windowMs };
        buckets.set(key, bucket);
      }
      bucket.count += 1;
      return {
        allowed: bucket.count <= options.max,
        remaining: Math.max(0, options.max - bucket.count),
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
      };
    },
    close() {
      clearInterval(sweep);
      buckets.clear();
    },
  };
}
