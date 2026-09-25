/**
 * `users` access of the users module (spec §11.1): listing with cursor pagination and search,
 * creation from an accepted invitation and the owner count of the last-owner rule.
 */
import { and, asc, desc, eq, lt, or, sql, type SQL } from 'drizzle-orm';

import { newId, type Db } from '@mjolnir/db';
import { roles, userRoles, users } from '@mjolnir/db/schema/tenant';
import { ilike } from '@mjolnir/db/sql';
import type { ListUsersQuery } from '@mjolnir/schemas';

import type { UserRow } from '../auth/repository.js';

export interface UserPage {
  rows: UserRow[];
  /** Cursor material of the next page, or null on the last one. */
  next: { createdAt: Date; id: string } | null;
}

export async function countUsers(db: Db): Promise<{ total: number; active: number }> {
  const [row] = await db
    .select({
      total: sql<number>`count(*)`,
      active: sql<number>`sum(case when ${users.status} = 'active' then 1 else 0 end)`,
    })
    .from(users);
  return { total: Number(row?.total ?? 0), active: Number(row?.active ?? 0) };
}

/** Newest first, keyset on `(created_at, id)`; `q` matches email or name. */
export async function listUsers(
  db: Db,
  query: ListUsersQuery,
  limit: number,
  after: { createdAt: Date; id: string } | null,
): Promise<UserPage> {
  const filters: SQL[] = [];
  if (query.status) filters.push(eq(users.status, query.status));
  if (query.q) {
    const pattern = `%${query.q.replace(/[%_\\]/g, '\\$&')}%`;
    filters.push(or(ilike(users.email, pattern), ilike(users.name, pattern)) as SQL);
  }
  if (after) {
    filters.push(
      or(
        lt(users.createdAt, after.createdAt),
        and(eq(users.createdAt, after.createdAt), lt(users.id, after.id)),
      ) as SQL,
    );
  }
  const rows = await db
    .select()
    .from(users)
    .where(filters.length > 0 ? and(...filters) : undefined)
    .orderBy(desc(users.createdAt), desc(users.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    rows: page,
    next: rows.length > limit && last ? { createdAt: last.createdAt, id: last.id } : null,
  };
}

export async function insertUser(
  db: Db,
  row: Pick<UserRow, 'email' | 'name' | 'passwordHash' | 'locale' | 'timezone' | 'status'> & {
    emailVerifiedAt: Date | null;
  },
): Promise<UserRow> {
  const now = new Date();
  const full: UserRow = {
    id: newId(),
    ...row,
    lastLoginAt: null,
    avatarFileId: null,
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(users).values(full);
  return full;
}

/** Active users holding the `owner` role (spec §11.1: the last one cannot be disabled or demoted). */
export async function listActiveOwnerIds(db: Db): Promise<string[]> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(and(eq(roles.key, 'owner'), eq(users.status, 'active')))
    .orderBy(asc(users.id));
  return [...new Set(rows.map((row) => row.id))];
}
