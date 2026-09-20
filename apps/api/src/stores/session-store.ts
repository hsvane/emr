/**
 * `SessionStore` (spec §12.2, §9.1): sessions are platform data keyed by the SHA-256 of the
 * opaque cookie token. The `sql` implementation lives on the system database; the `redis` one
 * arrives in Stage 5 and keeps this interface.
 */
import { and, desc, eq, lt, ne, or } from 'drizzle-orm';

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
