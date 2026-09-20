/**
 * Store parity (spec §12.1, §18.2): every `CacheStore`, `RateLimitStore`, `SessionStore` and
 * `LockProvider` implementation behaves the same. The suite runs the memory and SQL variants on
 * the embedded Postgres and the Redis variants only when `REDIS_URL` is set. The pg-boss
 * `JobQueue` (the `sql` backend) is exercised end to end: enqueue, work, dead letters, retry.
 */
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { newId } from '@mjolnir/db';
import { silentLog } from '@mjolnir/db/testing';

import { startTestApp, type TestApp } from './support/app.js';
import {
  type CacheStore,
  cleanupExpiredCache,
  createMemoryCacheStore,
  createRedisCacheStore,
  createSqlCacheStore,
  prefixedCacheStore,
} from '../src/stores/cache-store.js';
import { createPgBossJobQueue } from '../src/stores/job-queue-pgboss.js';
import { type JobQueue, type QueuedJob } from '../src/stores/job-queue.js';
import {
  type LockProvider,
  createMemoryLockProvider,
  createRedisLockProvider,
  createSqlLockProvider,
} from '../src/stores/lock-provider.js';
import {
  type RateLimitStore,
  cleanupExpiredRateLimits,
  createMemoryRateLimitStore,
  createRedisRateLimitStore,
  createSqlRateLimitStore,
} from '../src/stores/rate-limit-store.js';
import {
  type NewSession,
  type SessionStore,
  createRedisSessionStore,
  createSqlSessionStore,
} from '../src/stores/session-store.js';

const REDIS_URL = process.env.REDIS_URL;

/** A settable clock for the implementations that accept one. */
function clock(start = Date.parse('2026-06-01T00:00:00.000Z')) {
  let at = start;
  return { now: () => at, advance: (ms: number) => (at += ms) };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor<T>(probe: () => Promise<T | null | undefined | false>, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('timed out waiting');
    await sleep(200);
  }
}

describe('stores', () => {
  let t: TestApp;
  let redis: Redis | null = null;

  beforeAll(async () => {
    t = await startTestApp({
      config: { TENANCY_MODE: 'multi', TENANCY_RESOLUTION: 'path' },
      tenants: [{ slug: 'acme' }, { slug: 'beta' }],
    });
    if (REDIS_URL) {
      redis = new Redis(REDIS_URL, { lazyConnect: true });
      await redis.connect();
    }
  }, 120_000);

  afterAll(async () => {
    if (redis) {
      await redis.quit();
    }
    await t?.close();
  });

  // ---------------------------------------------------------------------------------------
  // CacheStore
  // ---------------------------------------------------------------------------------------
  describe.each([
    ['memory', () => ({ store: createMemoryCacheStore({ now: () => 0 }), clock: null })],
    [
      'sql',
      () => {
        const c = clock();
        return { store: createSqlCacheStore(t.data.system, c.now), clock: c };
      },
    ],
  ])('CacheStore (%s)', (_name, build) => {
    it('gets, sets, deletes and expires', async () => {
      const { store, clock: c } = build();
      const memoryClock = c ?? null;
      const key = `k:${newId()}`;
      expect(await store.get(key)).toBeNull();
      await store.set(key, { a: 1 }, 60);
      expect(await store.get(key)).toEqual({ a: 1 });
      await store.set(key, 'text', 60);
      expect(await store.get(key)).toBe('text');
      await store.delete(key);
      expect(await store.get(key)).toBeNull();
      // Setting with a non-positive TTL removes the entry.
      await store.set(key, 1, 60);
      await store.set(key, 1, 0);
      expect(await store.get(key)).toBeNull();
      if (memoryClock) {
        await store.set(key, 'soon', 10);
        memoryClock.advance(11_000);
        expect(await store.get(key)).toBeNull();
      }
    });

    it('deletes by prefix and fills through getOrSet once', async () => {
      const { store } = build();
      const prefix = `p:${newId()}:`;
      await store.set(`${prefix}a`, 1, 60);
      await store.set(`${prefix}b`, 2, 60);
      await store.set(`${prefix}_c%`, 3, 60);
      await store.set(`other:${prefix}`, 4, 60);
      await store.deletePrefix(prefix);
      expect(await store.get(`${prefix}a`)).toBeNull();
      expect(await store.get(`${prefix}b`)).toBeNull();
      expect(await store.get(`${prefix}_c%`)).toBeNull();
      expect(await store.get(`other:${prefix}`)).toBe(4);

      let calls = 0;
      const key = `g:${newId()}`;
      const fill = async () => {
        calls += 1;
        return { filled: true };
      };
      expect(await store.getOrSet(key, 60, fill)).toEqual({ filled: true });
      expect(await store.getOrSet(key, 60, fill)).toEqual({ filled: true });
      expect(calls).toBe(1);
    });

    it('prefixes keys through prefixedCacheStore', async () => {
      const { store } = build();
      const scoped = prefixedCacheStore(store, 'mj:t:x:');
      await scoped.set('k', 1, 60);
      expect(await store.get('mj:t:x:k')).toBe(1);
      await scoped.deletePrefix('k');
      expect(await store.get('mj:t:x:k')).toBeNull();
    });
  });

  it('memory cache honours the TTL with an injected clock', async () => {
    const c = clock();
    const store = createMemoryCacheStore({ now: c.now });
    await store.set('k', 1, 5);
    c.advance(4_000);
    expect(await store.get('k')).toBe(1);
    c.advance(2_000);
    expect(await store.get('k')).toBeNull();
  });

  it('cleanupExpiredCache removes only the expired rows', async () => {
    const c = clock();
    const store = createSqlCacheStore(t.data.system, c.now);
    const a = `c:${newId()}`;
    const b = `c:${newId()}`;
    await store.set(a, 1, 10);
    await store.set(b, 1, 1_000);
    const removed = await cleanupExpiredCache(t.data.system.write, new Date(c.now() + 20_000));
    expect(removed).toBeGreaterThanOrEqual(1);
    c.advance(20_000);
    expect(await store.get(a)).toBeNull();
    expect(await store.get(b)).toBe(1);
  });

  // ---------------------------------------------------------------------------------------
  // RateLimitStore
  // ---------------------------------------------------------------------------------------
  describe.each([
    ['memory', (now: () => number): RateLimitStore => createMemoryRateLimitStore(now)],
    ['sql', (now: () => number): RateLimitStore => createSqlRateLimitStore(t.data.system, now)],
  ])('RateLimitStore (%s)', (_name, build) => {
    it('counts hits within the window and resets after it', async () => {
      const c = clock();
      const store = build(c.now);
      const key = `rl:${newId()}`;
      const first = await store.hit(key, 60_000, 3);
      expect(first).toMatchObject({ allowed: true, remaining: 2 });
      expect(first.resetAt.getTime()).toBe(c.now() + 60_000);
      await store.hit(key, 60_000, 3);
      const third = await store.hit(key, 60_000, 3);
      expect(third).toMatchObject({ allowed: true, remaining: 0 });
      const fourth = await store.hit(key, 60_000, 3);
      expect(fourth).toMatchObject({ allowed: false, remaining: 0 });
      // The window keeps its original reset time while it lasts.
      expect(fourth.resetAt.getTime()).toBe(first.resetAt.getTime());
      c.advance(61_000);
      const fresh = await store.hit(key, 60_000, 3);
      expect(fresh).toMatchObject({ allowed: true, remaining: 2 });
      expect(fresh.resetAt.getTime()).toBe(c.now() + 60_000);
    });

    it('keeps keys independent', async () => {
      const c = clock();
      const store = build(c.now);
      const a = `rl:${newId()}`;
      const b = `rl:${newId()}`;
      await store.hit(a, 60_000, 1);
      expect((await store.hit(a, 60_000, 1)).allowed).toBe(false);
      expect((await store.hit(b, 60_000, 1)).allowed).toBe(true);
    });
  });

  it('cleanupExpiredRateLimits drops finished windows', async () => {
    const c = clock();
    const store = createSqlRateLimitStore(t.data.system, c.now);
    const key = `rl:${newId()}`;
    await store.hit(key, 1_000, 5);
    expect(await cleanupExpiredRateLimits(t.data.system.write, new Date(c.now() - 1))).toBe(0);
    expect(await cleanupExpiredRateLimits(t.data.system.write, new Date(c.now() + 1))).toBeGreaterThanOrEqual(1);
  });

  // ---------------------------------------------------------------------------------------
  // SessionStore
  // ---------------------------------------------------------------------------------------
  const newSession = (tenantId: string, patch: Partial<NewSession> = {}): NewSession => ({
    tokenHash: `h:${newId()}`,
    tenantId,
    userId: newId(),
    impersonatorUserId: null,
    roleKey: null,
    state: 'active',
    mfaVerifiedAt: null,
    idleExpiresAt: new Date('2030-01-01T00:00:00.000Z'),
    absoluteExpiresAt: new Date('2030-06-01T00:00:00.000Z'),
    ip: '127.0.0.1',
    userAgent: 'vitest',
    reason: null,
    ...patch,
  });

  // `sessions.tenant_id` references `tenants`, so the suites use real tenant ids.
  const tenantOf = (slug: string) => {
    const id = t.tenantIds[slug];
    if (!id) throw new Error(`no tenant ${slug}`);
    return id;
  };
  const sessionSuites: Array<[string, () => SessionStore]> = [
    ['sql', () => createSqlSessionStore(t.data.system)],
  ];
  if (REDIS_URL) {
    sessionSuites.push(['redis', () => createRedisSessionStore(redis as Redis, `mjtest:${newId()}`)]);
  }

  describe.each(sessionSuites)('SessionStore (%s)', (_name, build) => {
    it('creates, reads by id and by token hash, touches and updates', async () => {
      const store = build();
      const tenantId = tenantOf('acme');
      const created = await store.create(newSession(tenantId));
      expect(created.id).toBeTruthy();
      expect(created.createdAt).toBeInstanceOf(Date);
      expect(created.lastSeenAt).toBeInstanceOf(Date);
      expect(await store.get(created.id)).toMatchObject({ id: created.id, tenantId, state: 'active' });
      expect(await store.getByTokenHash(created.tokenHash)).toMatchObject({ id: created.id });
      expect(await store.get(newId())).toBeNull();
      expect(await store.getByTokenHash('nope')).toBeNull();

      const at = new Date('2026-06-01T12:00:00.000Z');
      const idle = new Date('2026-06-01T12:30:00.000Z');
      await store.touch(created.id, at, idle);
      const touched = await store.get(created.id);
      expect(touched?.lastSeenAt.toISOString()).toBe(at.toISOString());
      expect(touched?.idleExpiresAt.toISOString()).toBe(idle.toISOString());

      const verified = new Date('2026-06-01T12:01:00.000Z');
      await store.update(created.id, { state: 'pending_mfa', mfaVerifiedAt: verified, tokenHash: 'rotated' });
      const updated = await store.get(created.id);
      expect(updated).toMatchObject({ state: 'pending_mfa', tokenHash: 'rotated' });
      expect(updated?.mfaVerifiedAt?.toISOString()).toBe(verified.toISOString());
      expect(await store.getByTokenHash(created.tokenHash)).toBeNull();
      expect(await store.getByTokenHash('rotated')).toMatchObject({ id: created.id });

      await store.delete(created.id);
      expect(await store.get(created.id)).toBeNull();
      expect(await store.getByTokenHash('rotated')).toBeNull();
    });

    it('lists and revokes by user, optionally keeping one, and by tenant', async () => {
      const store = build();
      const tenantId = tenantOf('acme');
      const userId = newId();
      const keep = await store.create(newSession(tenantId, { userId }));
      await store.create(newSession(tenantId, { userId }));
      await store.create(newSession(tenantId, { userId }));
      const other = await store.create(newSession(tenantId));
      const elsewhere = await store.create(newSession(tenantOf('beta'), { userId }));

      expect((await store.listByUser(tenantId, userId)).map((s) => s.id).sort()).toHaveLength(3);
      expect(await store.deleteByUser(tenantId, userId, keep.id)).toBe(2);
      expect((await store.listByUser(tenantId, userId)).map((s) => s.id)).toEqual([keep.id]);
      expect(await store.get(other.id)).not.toBeNull();
      expect(await store.get(elsewhere.id)).not.toBeNull();
      expect(await store.deleteByUser(tenantId, userId)).toBe(1);
      expect(await store.listByUser(tenantId, userId)).toEqual([]);

      expect(await store.deleteByTenant(tenantId)).toBe(1);
      expect(await store.get(other.id)).toBeNull();
      expect(await store.get(elsewhere.id)).not.toBeNull();
    });

    it('deleteExpired removes sessions past either expiry', async () => {
      const store = build();
      const tenantId = tenantOf('beta');
      const idle = await store.create(
        newSession(tenantId, { idleExpiresAt: new Date('2026-01-01T00:00:00.000Z') }),
      );
      const absolute = await store.create(
        newSession(tenantId, { absoluteExpiresAt: new Date('2026-01-01T00:00:00.000Z') }),
      );
      const alive = await store.create(newSession(tenantId));
      const removed = await store.deleteExpired(new Date('2026-06-01T00:00:00.000Z'));
      expect(removed).toBeGreaterThanOrEqual(2);
      expect(await store.get(idle.id)).toBeNull();
      expect(await store.get(absolute.id)).toBeNull();
      expect(await store.get(alive.id)).not.toBeNull();
    });
  });

  // ---------------------------------------------------------------------------------------
  // LockProvider
  // ---------------------------------------------------------------------------------------
  describe.each([
    ['memory', (now: () => number): LockProvider => createMemoryLockProvider(now)],
    ['sql', (now: () => number): LockProvider => createSqlLockProvider(t.data.system, now)],
  ])('LockProvider (%s)', (_name, build) => {
    it('runs the function under the lock and refuses a second holder', async () => {
      const c = clock();
      const locks = build(c.now);
      const name = `lock:${newId()}`;
      let inner: unknown = 'unset';
      const outer = await locks.withLock(name, 10_000, async () => {
        inner = await locks.withLock(name, 10_000, async () => 'inner');
        return 'outer';
      });
      expect(outer).toBe('outer');
      expect(inner).toBeUndefined();
      // Released on return: the lock can be taken again.
      expect(await locks.withLock(name, 10_000, async () => 'again')).toBe('again');
    });

    it('releases the lock when the function throws', async () => {
      const c = clock();
      const locks = build(c.now);
      const name = `lock:${newId()}`;
      await expect(
        locks.withLock(name, 10_000, async () => {
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');
      expect(await locks.withLock(name, 10_000, async () => 'free')).toBe('free');
    });

    it('lets an expired lease be taken over', async () => {
      const c = clock();
      const locks = build(c.now);
      const name = `lock:${newId()}`;
      let release: () => void = () => {};
      const blocked = new Promise<void>((resolve) => {
        release = resolve;
      });
      const holder = locks.withLock(name, 1_000, () => blocked);
      await sleep(20);
      expect(await locks.withLock(name, 1_000, async () => 'no')).toBeUndefined();
      c.advance(1_500);
      expect(await locks.withLock(name, 1_000, async () => 'taken over')).toBe('taken over');
      release();
      await holder;
    });
  });

  // ---------------------------------------------------------------------------------------
  // JobQueue on pg-boss (the `sql` backend)
  // ---------------------------------------------------------------------------------------
  describe('JobQueue (pg-boss)', () => {
    let queue: JobQueue;
    const seen: QueuedJob[] = [];
    let failing = true;

    beforeAll(async () => {
      const url = await t.postgres.createDatabase('boss');
      queue = createPgBossJobQueue({ url, ssl: false, service: 'test', log: silentLog, max: 3 });
      await queue.work('default', async (job) => {
        seen.push(job);
        if (job.name === 'explode' && failing) throw new Error('kaboom');
      });
      await queue.start();
    }, 60_000);

    afterAll(async () => {
      await queue?.stop();
      await queue?.close();
    });

    it('runs an enqueued job with its envelope and attempt counters', async () => {
      const tenantId = newId();
      const id = await queue.enqueue('default', {
        name: 'hello',
        tenantId,
        payload: { n: 1 },
        requestId: 'req-1',
        actor: { actorType: 'system' },
      });
      expect(id.startsWith('default:')).toBe(true);
      const job = await waitFor(async () => seen.find((j) => j.id === id));
      expect(job).toMatchObject({
        queue: 'default',
        name: 'hello',
        tenantId,
        payload: { n: 1 },
        requestId: 'req-1',
        actor: { actorType: 'system' },
        attempt: 1,
      });
      expect(job.maxAttempts).toBeGreaterThanOrEqual(1);
      expect(job.signal).toBeInstanceOf(AbortSignal);
    }, 30_000);

    it('deduplicates on singletonKey and cancels queued jobs', async () => {
      const tenantId = newId();
      const runAt = new Date(Date.now() + 3600_000);
      const key = `single:${newId()}`;
      const first = await queue.enqueue('default', { name: 'later', tenantId, payload: {} }, { runAt, singletonKey: key });
      const second = await queue.enqueue('default', { name: 'later', tenantId, payload: {} }, { runAt, singletonKey: key });
      expect(second).toBe(first);
      // Counts come from pg-boss's monitor cache (refreshed every minute), so only their shape
      // is asserted here.
      const stats = await queue.stats();
      expect(stats.map((s) => s.queue)).toContain('default');
      for (const s of stats) {
        expect(typeof s.queued).toBe('number');
        expect(typeof s.scheduled).toBe('number');
      }
      expect(await queue.cancel(first)).toBe(true);
      expect(await queue.cancel(first)).toBe(false);
      expect(await queue.cancel('default:not-an-id')).toBe(false);
    }, 30_000);

    it('dead-letters a job that exhausted its attempts, then retries and discards', async () => {
      const tenantId = newId();
      failing = true;
      const id = await queue.enqueue(
        'default',
        { name: 'explode', tenantId, payload: { boom: true } },
        { maxAttempts: 1 },
      );
      const letter = await waitFor(async () => {
        const letters = await queue.deadLetters({ tenantId });
        return letters.find((l) => l.name === 'explode');
      });
      expect(letter).toMatchObject({ queue: 'default', tenantId, payload: { boom: true }, attempts: 1 });
      expect(letter.error).toContain('kaboom');
      expect(letter.failedAt).toBeInstanceOf(Date);
      expect(seen.filter((j) => j.id === id)).toHaveLength(1);

      // Retry re-enqueues on the original queue; this time the handler succeeds.
      failing = false;
      expect(await queue.retry(letter.id)).toBe(true);
      expect(await queue.retry(letter.id)).toBe(false);
      expect((await queue.deadLetters({ tenantId })).find((l) => l.id === letter.id)).toBeUndefined();
      await waitFor(async () => seen.filter((j) => j.name === 'explode' && j.tenantId === tenantId).length === 2);

      // Discard drops a dead letter for good.
      failing = true;
      await queue.enqueue('default', { name: 'explode', tenantId, payload: { second: true } }, { maxAttempts: 1 });
      const again = await waitFor(async () => {
        const letters = await queue.deadLetters({ tenantId });
        return letters.find((l) => (l.payload as { second?: boolean }).second === true);
      });
      expect(await queue.discard(again.id)).toBe(true);
      expect(await queue.discard(again.id)).toBe(false);
      expect((await queue.deadLetters({ tenantId })).find((l) => l.id === again.id)).toBeUndefined();
    }, 60_000);
  });

  // ---------------------------------------------------------------------------------------
  // Redis variants: only when a Redis is reachable.
  // ---------------------------------------------------------------------------------------
  describe.skipIf(!REDIS_URL)('redis stores', () => {
    const prefix = () => `mjtest:${newId()}`;

    it('cache store round-trips, expires and deletes by prefix', async () => {
      const store: CacheStore = createRedisCacheStore(redis as Redis, prefix());
      await store.set('a', { v: 1 }, 60);
      await store.set('a:b', 2, 60);
      expect(await store.get('a')).toEqual({ v: 1 });
      await store.deletePrefix('a:');
      expect(await store.get('a:b')).toBeNull();
      expect(await store.get('a')).toEqual({ v: 1 });
      await store.set('short', 1, 1);
      await sleep(1_500);
      expect(await store.get('short')).toBeNull();
    });

    it('rate limit store counts and resets', async () => {
      const store = createRedisRateLimitStore(redis as Redis, prefix());
      const key = `k:${newId()}`;
      expect((await store.hit(key, 1_000, 2)).allowed).toBe(true);
      expect((await store.hit(key, 1_000, 2)).allowed).toBe(true);
      expect((await store.hit(key, 1_000, 2)).allowed).toBe(false);
      await sleep(1_200);
      expect((await store.hit(key, 1_000, 2)).allowed).toBe(true);
    });

    it('lock provider is exclusive and expires', async () => {
      const locks = createRedisLockProvider(redis as Redis, prefix());
      const name = `lock:${newId()}`;
      const inner = await locks.withLock(name, 5_000, () => locks.withLock(name, 5_000, async () => 'in'));
      expect(inner).toBeUndefined();
      expect(await locks.withLock(name, 5_000, async () => 'ok')).toBe('ok');
    });
  });
});
