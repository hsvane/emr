/**
 * `ai_interactions` and `ai_lessons` access (spec §11.7). Every function takes a `Db` from
 * `ctx.db`; nothing here opens a connection of its own (hard rule 2).
 */
import { and, desc, eq, gte, isNotNull, lt, lte, or, sql } from 'drizzle-orm';

import type { Db } from '@mjolnir/db';
import { aiInteractions, aiLessons } from '@mjolnir/db/schema/tenant';
import type { AiInteraction, AiLesson } from '@mjolnir/schemas';

import { iso, isoOrNull } from '../../lib/schemas.js';

export type AiInteractionRow = typeof aiInteractions.$inferSelect;
export type AiLessonRow = typeof aiLessons.$inferSelect;

export function toAiInteraction(row: AiInteractionRow): AiInteraction {
  return {
    id: row.id,
    kind: row.kind,
    taskKey: row.taskKey,
    taskId: row.taskId,
    conversationId: row.conversationId,
    provider: row.provider,
    model: row.model,
    request: row.request ?? null,
    response: row.response ?? null,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    durationMs: row.durationMs,
    status: row.status,
    errorCode: row.errorCode,
    error: row.error,
    rating: row.rating,
    correction: row.correction,
    comment: row.comment,
    feedbackBy: row.feedbackBy,
    feedbackAt: isoOrNull(row.feedbackAt),
    requestedBy: row.requestedBy,
    createdAt: iso(row.createdAt),
  };
}

export function toAiLesson(row: AiLessonRow): AiLesson {
  return {
    id: row.id,
    taskKey: row.taskKey,
    trigger: row.trigger,
    summary: row.summary,
    instruction: row.instruction,
    sourceInteractionId: row.sourceInteractionId,
    enabled: row.enabled,
    createdBy: row.createdBy,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export type InsertInteraction = typeof aiInteractions.$inferInsert;

export async function insertInteraction(db: Db, values: InsertInteraction): Promise<void> {
  await db.insert(aiInteractions).values(values);
}

export async function findInteractionById(db: Db, id: string): Promise<AiInteractionRow | null> {
  const [row] = await db.select().from(aiInteractions).where(eq(aiInteractions.id, id)).limit(1);
  return row ?? null;
}

export interface InteractionFilters {
  kind?: AiInteractionRow['kind'];
  status?: AiInteractionRow['status'];
  rating?: AiInteractionRow['rating'];
  conversationId?: string;
  /** Restricts the list to one requester — how `ai.use` without `ai.manage` sees it (§11.7). */
  requestedBy?: string;
  from?: Date;
  to?: Date;
}

export interface InteractionPage {
  /** Exclusive: rows strictly before `(createdAt, id)` in the `createdAt desc, id desc` order. */
  after?: { createdAt: Date; id: string };
  limit: number;
}

function interactionConditions(filters: InteractionFilters, page?: InteractionPage) {
  return [
    filters.kind !== undefined ? eq(aiInteractions.kind, filters.kind) : undefined,
    filters.status !== undefined ? eq(aiInteractions.status, filters.status) : undefined,
    filters.rating !== undefined && filters.rating !== null
      ? eq(aiInteractions.rating, filters.rating)
      : undefined,
    filters.conversationId !== undefined
      ? eq(aiInteractions.conversationId, filters.conversationId)
      : undefined,
    filters.requestedBy !== undefined
      ? eq(aiInteractions.requestedBy, filters.requestedBy)
      : undefined,
    filters.from !== undefined ? gte(aiInteractions.createdAt, filters.from) : undefined,
    filters.to !== undefined ? lte(aiInteractions.createdAt, filters.to) : undefined,
    page?.after !== undefined
      ? or(
          lt(aiInteractions.createdAt, page.after.createdAt),
          and(
            eq(aiInteractions.createdAt, page.after.createdAt),
            lt(aiInteractions.id, page.after.id),
          ),
        )
      : undefined,
  ];
}

/** Returns up to `limit + 1` rows so the caller knows whether a next page exists. */
export async function listInteractions(
  db: Db,
  filters: InteractionFilters,
  page: InteractionPage,
): Promise<AiInteractionRow[]> {
  return db
    .select()
    .from(aiInteractions)
    .where(and(...interactionConditions(filters, page)))
    .orderBy(desc(aiInteractions.createdAt), desc(aiInteractions.id))
    .limit(page.limit + 1);
}

/**
 * Tokens consumed since `since`, both directions — the monthly budget of §11.7. Failed calls
 * count too: the provider billed them.
 */
export async function sumTokensSince(db: Db, since: Date): Promise<number> {
  const [row] = await db
    .select({
      total: sql<number>`coalesce(sum(${aiInteractions.inputTokens} + ${aiInteractions.outputTokens}), 0)`,
    })
    .from(aiInteractions)
    .where(gte(aiInteractions.createdAt, since));
  return Number(row?.total ?? 0);
}

export interface FeedbackValues {
  rating: NonNullable<AiInteractionRow['rating']>;
  correction: string | null;
  comment: string | null;
  feedbackBy: string | null;
  feedbackAt: Date;
}

export async function setInteractionFeedback(
  db: Db,
  id: string,
  values: FeedbackValues,
): Promise<void> {
  await db.update(aiInteractions).set(values).where(eq(aiInteractions.id, id));
}

/** Deletes interactions older than `before`; the `ai.history_cleanup` cron (§11.7). */
export async function deleteInteractionsBefore(db: Db, before: Date): Promise<number> {
  const rows = await db
    .select({ id: aiInteractions.id })
    .from(aiInteractions)
    .where(lt(aiInteractions.createdAt, before))
    .limit(1000);
  if (rows.length === 0) return 0;
  for (const row of rows) {
    await db.delete(aiInteractions).where(eq(aiInteractions.id, row.id));
  }
  return rows.length;
}

/** Interactions rated `up`, newest first — the few-shot examples of the system prompt (§11.7). */
export async function listRatedExamples(
  db: Db,
  taskKey: string,
  limit: number,
): Promise<AiInteractionRow[]> {
  if (limit <= 0) return [];
  return db
    .select()
    .from(aiInteractions)
    .where(
      and(
        eq(aiInteractions.taskKey, taskKey),
        eq(aiInteractions.rating, 'up'),
        eq(aiInteractions.status, 'succeeded'),
        isNotNull(aiInteractions.response),
      ),
    )
    .orderBy(desc(aiInteractions.createdAt), desc(aiInteractions.id))
    .limit(limit);
}

// --- lessons ---------------------------------------------------------------------------------

export type InsertLesson = typeof aiLessons.$inferInsert;

export async function insertLesson(db: Db, values: InsertLesson): Promise<void> {
  await db.insert(aiLessons).values(values);
}

export async function findLessonById(db: Db, id: string): Promise<AiLessonRow | null> {
  const [row] = await db.select().from(aiLessons).where(eq(aiLessons.id, id)).limit(1);
  return row ?? null;
}

export interface LessonPage {
  after?: { createdAt: Date; id: string };
  limit: number;
}

export async function listLessons(
  db: Db,
  filters: { enabled?: boolean; taskKey?: string },
  page: LessonPage,
): Promise<AiLessonRow[]> {
  return db
    .select()
    .from(aiLessons)
    .where(
      and(
        filters.enabled !== undefined ? eq(aiLessons.enabled, filters.enabled) : undefined,
        filters.taskKey !== undefined ? eq(aiLessons.taskKey, filters.taskKey) : undefined,
        page.after !== undefined
          ? or(
              lt(aiLessons.createdAt, page.after.createdAt),
              and(eq(aiLessons.createdAt, page.after.createdAt), lt(aiLessons.id, page.after.id)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(aiLessons.createdAt), desc(aiLessons.id))
    .limit(page.limit + 1);
}

/** Enabled lessons that apply to `taskKey` (its own plus the ones with a null key). */
export async function listEnabledLessons(db: Db, taskKey: string): Promise<AiLessonRow[]> {
  const rows = await db
    .select()
    .from(aiLessons)
    .where(eq(aiLessons.enabled, true))
    .orderBy(desc(aiLessons.updatedAt), desc(aiLessons.id))
    .limit(200);
  return rows.filter((row) => row.taskKey === null || row.taskKey === taskKey);
}

export async function updateLesson(
  db: Db,
  id: string,
  values: Partial<InsertLesson> & { updatedAt: Date },
): Promise<void> {
  await db.update(aiLessons).set(values).where(eq(aiLessons.id, id));
}

export async function deleteLesson(db: Db, id: string): Promise<void> {
  await db.delete(aiLessons).where(eq(aiLessons.id, id));
}
