/**
 * `SessionStore` (spec §12.2, §9.1): sessions are platform data keyed by the SHA-256 of the
 * opaque cookie token. The `sql` implementation lives on the system database; the `redis` one
 * keeps a hash per session plus index sets by token hash and by user (spec §12.1).
 */
import { and, desc, eq, lt, ne, or } from 'drizzle-orm';
import type { Redis } from 'ioredis';

import { newId, type Db, type RequestDb } from '@mjolnir/db';
import { sessions } from '@mjolnir/db/schema/platform';

export type SessionState = 'active' | 'pending_mfa';

export interface Session {
  id: string;
  tokenHash: string;
  tenantId: string;
  /** Null for impersonation sessions, which act as `roleKey` instead of a user. */
  userId: string | null;
  impersonatorUserId: string | null;
  roleKey: string | null;
  state: SessionState;
  mfaVerifiedAt: Date | null;
  createdAt: Date;
  lastSeenAt: Date;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  ip: string | null;
  userAgent: string | null;
  reason: string | null;
}

export type NewSession = Omit<Session, 'id' | 'createdAt' | 'lastSeenAt'> & { id?: string };

export type SessionPatch = Partial<
  Pick<Session, 'tokenHash' | 'state' | 'mfaVerifiedAt' | 'idleExpiresAt' | 'lastSeenAt'>
>;

export interface SessionStore {
  get(id: string): Promise<Session | null>;
  getByTokenHash(tokenHash: string): Promise<Session | null>;
  create(session: NewSession): Promise<Session>;
  /** Records activity; the auth plugin calls it at most once per minute per session. */
  touch(id: string, at: Date, idleExpiresAt: Date): Promise<void>;
  update(id: string, patch: SessionPatch): Promise<void>;
  delete(id: string): Promise<void>;
  /** Revokes every session of a user except `exceptId`; returns how many were removed. */
  deleteByUser(tenantId: string, userId: string, exceptId?: string): Promise<number>;
  deleteByTenant(tenantId: string): Promise<number>;
  listByUser(tenantId: string, userId: string): Promise<Session[]>;
  /** Removes sessions past either expiry; called by the cleanup cron (Stage 5). */
  deleteExpired(now: Date): Promise<number>;
}

type Row = typeof sessions.$inferSelect;

function toSession(row: Row): Session {
  return { ...row };
}

function affected(result: unknown): number {
  const count = (result as { rowCount?: number | null }).rowCount;
  return typeof count === 'number' ? count : 0;
}

/** `sql` implementation over the `sessions` table of the system database. */
export function createSqlSessionStore(system: RequestDb): SessionStore {
  const read = (): Db => system.read;
  const write = (): Db => system.write;

  return {
    async get(id) {
      const [row] = await read().select().from(sessions).where(eq(sessions.id, id)).limit(1);
      return row ? toSession(row) : null;
    },
    async getByTokenHash(tokenHash) {
      // A token is looked up right after the write that created or regenerated it, in a later
      // request; router stickiness does not span requests, so this read goes to the primary.
      const [row] = await system.primary
        .select()
        .from(sessions)
        .where(eq(sessions.tokenHash, tokenHash))
        .limit(1);
      return row ? toSession(row) : null;
    },
    async create(session) {
      const id = session.id ?? newId();
      const now = new Date();
      const row: Row = { ...session, id, createdAt: now, lastSeenAt: now };
      await write().insert(sessions).values(row);
      return toSession(row);
    },
    async touch(id, at, idleExpiresAt) {
      await write()
        .update(sessions)
        .set({ lastSeenAt: at, idleExpiresAt })
        .where(eq(sessions.id, id));
    },
    async update(id, patch) {
      if (Object.keys(patch).length === 0) return;
      await write().update(sessions).set(patch).where(eq(sessions.id, id));
    },
    async delete(id) {
      await write().delete(sessions).where(eq(sessions.id, id));
    },
    async deleteByUser(tenantId, userId, exceptId) {
      const result = await write()
        .delete(sessions)
        .where(
          and(
            eq(sessions.tenantId, tenantId),
            eq(sessions.userId, userId),
            exceptId ? ne(sessions.id, exceptId) : undefined,
          ),
        );
      return affected(result);
    },
    async deleteByTenant(tenantId) {
      const result = await write().delete(sessions).where(eq(sessions.tenantId, tenantId));
      return affected(result);
    },
    async listByUser(tenantId, userId) {
      const rows = await read()
        .select()
        .from(sessions)
        .where(and(eq(sessions.tenantId, tenantId), eq(sessions.userId, userId)))
        .orderBy(desc(sessions.lastSeenAt));
      return rows.map(toSession);
    },
    async deleteExpired(now) {
      const result = await write()
        .delete(sessions)
        .where(or(lt(sessions.idleExpiresAt, now), lt(sessions.absoluteExpiresAt, now)));
      return affected(result);
    },
  };
}

const DATE_FIELDS = [
  'mfaVerifiedAt',
  'createdAt',
  'lastSeenAt',
  'idleExpiresAt',
  'absoluteExpiresAt',
] as const;

function serialize(session: Session): string {
  return JSON.stringify(session);
}

function deserialize(raw: string): Session {
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  for (const field of DATE_FIELDS) {
    const value = parsed[field];
    parsed[field] = typeof value === 'string' ? new Date(value) : null;
  }
  return parsed as unknown as Session;
}

/**
 * `redis` implementation. Keys: `<prefix>:session:<id>` (JSON, expires at `absoluteExpiresAt`),
 * `<prefix>:session:token:<hash>` → id, `<prefix>:session:user:<tenantId>:<userId>` (set of ids)
 * and `<prefix>:session:tenant:<tenantId>` (set of ids). Idle expiry is enforced by the auth
 * plugin on read and by `deleteExpired`, exactly as in the `sql` store.
 */
export function createRedisSessionStore(redis: Redis, prefix: string): SessionStore {
  const ns = `${prefix}:session:`;
  const keyOf = (id: string) => `${ns}${id}`;
  const tokenKey = (hash: string) => `${ns}token:${hash}`;
  const userKey = (tenantId: string, userId: string) => `${ns}user:${tenantId}:${userId}`;
  const tenantKey = (tenantId: string) => `${ns}tenant:${tenantId}`;

  const ttlMs = (session: Session) => Math.max(1000, session.absoluteExpiresAt.getTime() - Date.now());

  const load = async (id: string): Promise<Session | null> => {
    const raw = await redis.get(keyOf(id));
    return raw === null ? null : deserialize(raw);
  };

  const save = async (session: Session) => {
    await redis.set(keyOf(session.id), serialize(session), 'PX', ttlMs(session));
  };

  const remove = async (session: Session) => {
    const multi = redis.multi().del(keyOf(session.id)).del(tokenKey(session.tokenHash));
    if (session.userId) multi.srem(userKey(session.tenantId, session.userId), session.id);
    multi.srem(tenantKey(session.tenantId), session.id);
    await multi.exec();
  };

  const members = async (setKey: string): Promise<Session[]> => {
    const ids = await redis.smembers(setKey);
    const out: Session[] = [];
    for (const id of ids) {
      const session = await load(id);
      if (session) out.push(session);
      // The session key expired on its own: drop the dangling index entry.
      else await redis.srem(setKey, id);
    }
    return out;
  };

  return {
    get: load,
    async getByTokenHash(tokenHash) {
      const id = await redis.get(tokenKey(tokenHash));
      if (id === null) return null;
      const session = await load(id);
      if (session && session.tokenHash !== tokenHash) return null;
      return session;
    },
    async create(input) {
      const now = new Date();
      const session: Session = { ...input, id: input.id ?? newId(), createdAt: now, lastSeenAt: now };
      const px = ttlMs(session);
      const multi = redis
        .multi()
        .set(keyOf(session.id), serialize(session), 'PX', px)
        .set(tokenKey(session.tokenHash), session.id, 'PX', px)
        .sadd(tenantKey(session.tenantId), session.id);
      if (session.userId) multi.sadd(userKey(session.tenantId, session.userId), session.id);
      await multi.exec();
      return session;
    },
    async touch(id, at, idleExpiresAt) {
      const session = await load(id);
      if (!session) return;
      await save({ ...session, lastSeenAt: at, idleExpiresAt });
    },
    async update(id, patch) {
      if (Object.keys(patch).length === 0) return;
      const session = await load(id);
      if (!session) return;
      const next: Session = { ...session, ...patch };
      if (patch.tokenHash && patch.tokenHash !== session.tokenHash) {
        await redis
          .multi()
          .del(tokenKey(session.tokenHash))
          .set(tokenKey(patch.tokenHash), id, 'PX', ttlMs(next))
          .exec();
      }
      await save(next);
    },
    async delete(id) {
      const session = await load(id);
      if (session) await remove(session);
    },
    async deleteByUser(tenantId, userId, exceptId) {
      let removed = 0;
      for (const session of await members(userKey(tenantId, userId))) {
        if (session.id === exceptId) continue;
        await remove(session);
        removed += 1;
      }
      return removed;
    },
    async deleteByTenant(tenantId) {
      let removed = 0;
      for (const session of await members(tenantKey(tenantId))) {
        await remove(session);
        removed += 1;
      }
      return removed;
    },
    async listByUser(tenantId, userId) {
      const list = await members(userKey(tenantId, userId));
      return list.sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime());
    },
    async deleteExpired(now) {
      // Absolute expiry is handled by Redis itself; idle expiry needs a scan of the live keys.
      let removed = 0;
      let cursor = '0';
      const pattern = `${ns}*`;
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 500);
        cursor = next;
        for (const key of keys) {
          const rest = key.slice(ns.length);
          if (rest.includes(':')) continue; // index keys
          const session = await load(rest);
          if (!session) continue;
          if (session.idleExpiresAt < now || session.absoluteExpiresAt < now) {
            await remove(session);
            removed += 1;
          }
        }
      } while (cursor !== '0');
      return removed;
    },
  };
}
