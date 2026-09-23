/**
 * Publishing data access (spec §7.5, §13.7, §13.8)
 *
 * Every function takes the `Db` from `ctx.db` (CLAUDE.md rule 2); tenant scoping is implicit
 * because each tenant has its own database.
 */

import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  lt,
  lte,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';

import type { Db } from '@mjolnir/db';
import { channels, socialPosts, socialPostTargets } from '@mjolnir/db/schema/tenant';

export type PostRow = typeof socialPosts.$inferSelect;
export type PostTargetRow = typeof socialPostTargets.$inferSelect;
export type PostStatus = PostRow['status'];
export type TargetStatus = PostTargetRow['status'];

/** A target joined with the channel columns the panel shows next to it. */
export interface PostTargetWithChannel extends PostTargetRow {
  channelType: (typeof channels.$inferSelect)['type'] | null;
  channelName: string | null;
}

export interface PostFilters {
  status?: PostStatus;
  /** Only posts with a target on this channel. */
  channel?: string;
  /** Inclusive bounds on `coalesce(scheduled_at, created_at)`. */
  from?: Date;
  to?: Date;
}

export interface PostPage {
  /** Exclusive: rows strictly before `(createdAt, id)` in the `createdAt desc, id desc` order. */
  after?: { createdAt: Date; id: string };
  limit: number;
}

/**
 * Newest first, keyset-paginated; returns up to `limit + 1` rows so the caller knows whether a
 * next page exists (same shape as `inbox/repository.ts#listConversationsPage`).
 */
export async function listPostsPage(
  db: Db,
  filters: PostFilters,
  page: PostPage,
): Promise<PostRow[]> {
  const effectiveDate = sql`coalesce(${socialPosts.scheduledAt}, ${socialPosts.createdAt})`;
  const conditions = [
    filters.status !== undefined ? eq(socialPosts.status, filters.status) : undefined,
    filters.channel !== undefined
      ? inArray(
          socialPosts.id,
          db
            .select({ id: socialPostTargets.postId })
            .from(socialPostTargets)
            .where(eq(socialPostTargets.channelId, filters.channel)),
        )
      : undefined,
    filters.from !== undefined ? sql`${effectiveDate} >= ${filters.from}` : undefined,
    filters.to !== undefined ? sql`${effectiveDate} <= ${filters.to}` : undefined,
    page.after !== undefined
      ? or(
          lt(socialPosts.createdAt, page.after.createdAt),
          and(eq(socialPosts.createdAt, page.after.createdAt), lt(socialPosts.id, page.after.id)),
        )
      : undefined,
  ];
  return db
    .select()
    .from(socialPosts)
    .where(and(...conditions))
    .orderBy(desc(socialPosts.createdAt), desc(socialPosts.id))
    .limit(page.limit + 1);
}

export async function getPostById(db: Db, id: string): Promise<PostRow | null> {
  const [row] = await db.select().from(socialPosts).where(eq(socialPosts.id, id)).limit(1);
  return row ?? null;
}

export async function insertPost(
  db: Db,
  row: Pick<PostRow, 'id' | 'authorId' | 'body' | 'media' | 'scheduledAt' | 'status'>,
): Promise<void> {
  await db.insert(socialPosts).values(row);
}

export async function updatePost(
  db: Db,
  id: string,
  patch: Partial<Pick<PostRow, 'body' | 'media' | 'scheduledAt' | 'status'>>,
): Promise<void> {
  await db
    .update(socialPosts)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(socialPosts.id, id));
}

export async function deletePost(db: Db, id: string): Promise<void> {
  await db.delete(socialPosts).where(eq(socialPosts.id, id));
}

/** `scheduled` posts whose time has come, oldest first (spec §13.7 scheduler). */
export async function findDuePosts(db: Db, now: Date, limit: number): Promise<PostRow[]> {
  return db
    .select()
    .from(socialPosts)
    .where(
      and(
        eq(socialPosts.status, 'scheduled'),
        isNotNull(socialPosts.scheduledAt),
        lte(socialPosts.scheduledAt, now),
      ),
    )
    .orderBy(asc(socialPosts.scheduledAt), asc(socialPosts.id))
    .limit(limit);
}

// --- Targets ---------------------------------------------------------------

export async function listTargetsByPost(db: Db, postId: string): Promise<PostTargetWithChannel[]> {
  const rows = await db
    .select({
      target: socialPostTargets,
      channelType: channels.type,
      channelName: channels.name,
    })
    .from(socialPostTargets)
    .leftJoin(channels, eq(channels.id, socialPostTargets.channelId))
    .where(eq(socialPostTargets.postId, postId))
    .orderBy(asc(socialPostTargets.createdAt), asc(socialPostTargets.id));
  return rows.map((r) => ({
    ...r.target,
    channelType: r.channelType ?? null,
    channelName: r.channelName ?? null,
  }));
}

/** Targets of many posts in one query (list serialization). */
export async function listTargetsByPosts(
  db: Db,
  postIds: string[],
): Promise<PostTargetWithChannel[]> {
  if (postIds.length === 0) return [];
  const rows = await db
    .select({
      target: socialPostTargets,
      channelType: channels.type,
      channelName: channels.name,
    })
    .from(socialPostTargets)
    .leftJoin(channels, eq(channels.id, socialPostTargets.channelId))
    .where(inArray(socialPostTargets.postId, postIds))
    .orderBy(asc(socialPostTargets.createdAt), asc(socialPostTargets.id));
  return rows.map((r) => ({
    ...r.target,
    channelType: r.channelType ?? null,
    channelName: r.channelName ?? null,
  }));
}

export async function getTargetById(db: Db, id: string): Promise<PostTargetRow | null> {
  const [row] = await db
    .select()
    .from(socialPostTargets)
    .where(eq(socialPostTargets.id, id))
    .limit(1);
  return row ?? null;
}

export async function insertTargets(
  db: Db,
  rows: Array<Pick<PostTargetRow, 'id' | 'postId' | 'channelId'>>,
): Promise<void> {
  if (rows.length === 0) return;
  await db
    .insert(socialPostTargets)
    .values(rows.map((r) => ({ ...r, status: 'pending' as const })));
}

/** Removes the post's targets on channels not in `keepChannelIds`. */
export async function deleteTargetsNotIn(
  db: Db,
  postId: string,
  keepChannelIds: string[],
): Promise<void> {
  const own = eq(socialPostTargets.postId, postId);
  if (keepChannelIds.length === 0) {
    await db.delete(socialPostTargets).where(own);
    return;
  }
  await db
    .delete(socialPostTargets)
    .where(and(own, notInArray(socialPostTargets.channelId, keepChannelIds)));
}

export async function updateTarget(
  db: Db,
  id: string,
  patch: Partial<
    Pick<
      PostTargetRow,
      'status' | 'externalPostId' | 'error' | 'publishedAt' | 'insights' | 'insightsFetchedAt'
    >
  >,
): Promise<void> {
  await db
    .update(socialPostTargets)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(socialPostTargets.id, id));
}

/** Resets the given targets to `pending` with no error (publish / retry). */
export async function resetTargets(db: Db, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db
    .update(socialPostTargets)
    .set({ status: 'pending', error: null, updatedAt: new Date() })
    .where(inArray(socialPostTargets.id, ids));
}

/** Published targets with a remote id whose post was published in the window (insights cron, §13.8). */
export async function listPublishedTargetsSince(db: Db, since: Date): Promise<PostTargetRow[]> {
  return db
    .select()
    .from(socialPostTargets)
    .where(
      and(
        eq(socialPostTargets.status, 'published'),
        isNotNull(socialPostTargets.externalPostId),
        gte(socialPostTargets.publishedAt, since),
      ),
    )
    .orderBy(asc(socialPostTargets.publishedAt));
}
