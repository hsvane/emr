/**
 * AI service (spec §11.7): everything the `ai` routes do around `ctx.ai`.
 *
 * The runner owns the provider calls, the gating and the `ai_interactions` rows; this layer owns
 * what the panel sees of them — who may read which interaction, the feedback that turns into a
 * lesson, and the manual lesson CRUD. Scope is decided here and never by the client: `ai.manage`
 * reads every row of the tenant, `ai.use` only the ones it requested itself.
 */
import type { Db } from '@mjolnir/db';
import type {
  AiFeedbackBody,
  AiInteraction,
  AiLesson,
  CreateAiLessonBody,
  RunAiBody,
  UpdateAiLessonBody,
} from '@mjolnir/schemas';

import { requesterId } from './engine.js';
import { createLesson, lessonFromCorrection, proposeLesson } from './learning.js';
import {
  deleteLesson as deleteLessonRow,
  findInteractionById,
  findLessonById,
  listInteractions,
  listLessons,
  setInteractionFeedback,
  toAiInteraction,
  toAiLesson,
  updateLesson as updateLessonRow,
  type AiInteractionRow,
  type FeedbackValues,
  type InsertLesson,
  type InteractionFilters,
} from './repository.js';
import type { AiInteractionsListQuery, AiLessonsListQuery } from './schemas.js';
import type { AiRunOutcome } from '../../lib/ai.js';
import type { RequestContext } from '../../lib/context.js';
import { cursorCodec, type CursorCodec } from '../../lib/cursor.js';
import { AppError } from '../../lib/problem.js';

const DEFAULT_LIMIT = 25;

/** Both lists sort by `createdAt desc, id desc`, so both cursors carry the same pair (§10.4). */
interface RowCursor extends Record<string, string> {
  createdAt: string;
  id: string;
}

const isRowCursor = (value: unknown): value is RowCursor =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as RowCursor).createdAt === 'string' &&
  typeof (value as RowCursor).id === 'string' &&
  !Number.isNaN(Date.parse((value as RowCursor).createdAt));

export function interactionCursor(secret: string): CursorCodec {
  return cursorCodec(secret, 'ai-interactions');
}

export function lessonCursor(secret: string): CursorCodec {
  return cursorCodec(secret, 'ai-lessons');
}

function decodeAfter(
  codec: CursorCodec,
  cursor: string | undefined,
): { createdAt: Date; id: string } | undefined {
  if (cursor === undefined) return undefined;
  const decoded = codec.decode(cursor, isRowCursor);
  return { createdAt: new Date(decoded.createdAt), id: decoded.id };
}

/** Repositories return `limit + 1` rows; the extra one only says that a next page exists. */
function takePage<T extends { createdAt: Date; id: string }>(
  codec: CursorCodec,
  rows: T[],
  limit: number,
): { items: T[]; nextCursor: string | null } {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  const nextCursor =
    rows.length > limit && last
      ? codec.encode({ createdAt: last.createdAt.toISOString(), id: last.id })
      : null;
  return { items, nextCursor };
}

/**
 * What the caller may read: every interaction of the tenant with `ai.manage`, otherwise only its
 * own (§11.7). An API key is nobody's requester, so without `ai.manage` it owns no row at all.
 */
type Visibility = { all: true } | { all: false; requester: string | null };

function visibility(ctx: RequestContext): Visibility {
  return ctx.can('ai.manage') ? { all: true } : { all: false, requester: requesterId(ctx) };
}

/**
 * The interaction the caller asked for. A row that exists but belongs to someone else answers
 * `404`, not `403`: whether it exists is not the caller's business either.
 */
async function requireInteraction(
  ctx: RequestContext,
  db: Db,
  id: string,
): Promise<AiInteractionRow> {
  const row = await findInteractionById(db, id);
  const scope = visibility(ctx);
  const visible =
    row !== null &&
    (scope.all || (scope.requester !== null && row.requestedBy === scope.requester));
  if (!visible || row === null) throw new AppError({ status: 404, code: 'not_found' });
  return row;
}

/**
 * `POST /v1/ai/run`. The runner checks the task type's own permission, runs or enqueues, and
 * records the interaction; the audit entry names the run and where its answer lives, never the
 * parameters or the result (§11.7).
 */
export async function runAi(ctx: RequestContext, body: RunAiBody): Promise<AiRunOutcome> {
  const outcome = await ctx.ai.run(body.taskKey, body.params ?? {}, {
    ...(body.mode !== undefined ? { mode: body.mode } : {}),
  });
  await ctx.audit({
    action: 'ai.run_requested',
    entityType: outcome.mode === 'sync' ? 'ai_interaction' : 'task',
    entityId: outcome.mode === 'sync' ? outcome.interactionId : outcome.taskId,
    after: { taskKey: body.taskKey, mode: outcome.mode },
  });
  return outcome;
}

export async function listAiInteractions(
  ctx: RequestContext,
  codec: CursorCodec,
  query: AiInteractionsListQuery,
): Promise<{ items: AiInteraction[]; nextCursor: string | null }> {
  const limit = query.limit ?? DEFAULT_LIMIT;
  const scope = visibility(ctx);

  const filters: InteractionFilters = {};
  if (query.kind !== undefined) filters.kind = query.kind;
  if (query.status !== undefined) filters.status = query.status;
  if (query.rating !== undefined) filters.rating = query.rating;
  if (query.conversationId !== undefined) filters.conversationId = query.conversationId;
  if (query.from !== undefined) filters.from = new Date(query.from);
  if (query.to !== undefined) filters.to = new Date(query.to);
  // `requestedBy` is a filter for `ai.manage` and an obligation for everyone else.
  if (scope.all) {
    if (query.requestedBy !== undefined) filters.requestedBy = query.requestedBy;
  } else {
    // Nothing is owned by an API key without `ai.manage`: an empty page, never an unfiltered one.
    if (scope.requester === null) return { items: [], nextCursor: null };
    filters.requestedBy = scope.requester;
  }

  const after = decodeAfter(codec, query.cursor);
  const rows = await listInteractions(ctx.db.read, filters, {
    limit,
    ...(after ? { after } : {}),
  });
  const page = takePage(codec, rows, limit);
  return { items: page.items.map(toAiInteraction), nextCursor: page.nextCursor };
}

export async function getAiInteraction(ctx: RequestContext, id: string): Promise<AiInteraction> {
  return toAiInteraction(await requireInteraction(ctx, ctx.db.read, id));
}

/**
 * `POST /v1/ai/interactions/:id/feedback`. A `down` with a correction proposes a lesson when
 * `ai.learning.auto_lessons` is on; the proposal is always disabled until someone reviews it.
 */
export async function giveFeedback(
  ctx: RequestContext,
  id: string,
  body: AiFeedbackBody,
): Promise<AiInteraction> {
  const correction = body.correction?.trim() ? body.correction.trim() : null;
  const comment = body.comment?.trim() ? body.comment.trim() : null;
  const values: FeedbackValues = {
    rating: body.rating,
    correction,
    comment,
    feedbackBy: requesterId(ctx),
    feedbackAt: new Date(),
  };

  await ctx.db.transaction(async (tx) => {
    const row = await requireInteraction(ctx, tx, id);
    await setInteractionFeedback(tx, id, values);
    await ctx.audit({
      action: 'ai.feedback_given',
      entityType: 'ai_interaction',
      entityId: id,
      before: { rating: row.rating },
      // The texts are the user's own words about a row it may read; only their presence is audited.
      after: { rating: values.rating, correction: correction !== null, comment: comment !== null },
    });
  });

  const updated = await requireInteraction(ctx, ctx.db.write, id);
  if (values.rating === 'down' && correction !== null) {
    const autoLessons = (await ctx.settings.get<boolean>('ai.learning.auto_lessons')) ?? false;
    await proposeLesson(ctx, { autoLessons }, lessonFromCorrection(updated, correction));
  }
  return toAiInteraction(updated);
}

export async function listAiLessons(
  ctx: RequestContext,
  codec: CursorCodec,
  query: AiLessonsListQuery,
): Promise<{ items: AiLesson[]; nextCursor: string | null }> {
  const limit = query.limit ?? DEFAULT_LIMIT;
  const after = decodeAfter(codec, query.cursor);
  const rows = await listLessons(
    ctx.db.read,
    {
      ...(query.enabled !== undefined ? { enabled: query.enabled } : {}),
      ...(query.taskKey !== undefined ? { taskKey: query.taskKey } : {}),
    },
    { limit, ...(after ? { after } : {}) },
  );
  const page = takePage(codec, rows, limit);
  return { items: page.items.map(toAiLesson), nextCursor: page.nextCursor };
}

export async function getAiLesson(ctx: RequestContext, id: string, db?: Db): Promise<AiLesson> {
  const row = await findLessonById(db ?? ctx.db.read, id);
  if (!row) throw new AppError({ status: 404, code: 'not_found' });
  return toAiLesson(row);
}

/** A hand-written lesson: `trigger = manual` and enabled unless the author says otherwise. */
export async function createAiLesson(
  ctx: RequestContext,
  body: CreateAiLessonBody,
): Promise<AiLesson> {
  const id = await createLesson(ctx, {
    trigger: 'manual',
    taskKey: body.taskKey ?? null,
    summary: body.summary,
    instruction: body.instruction,
    sourceInteractionId: body.sourceInteractionId ?? null,
    enabled: body.enabled ?? true,
  });
  return getAiLesson(ctx, id, ctx.db.write);
}

export async function updateAiLesson(
  ctx: RequestContext,
  id: string,
  body: UpdateAiLessonBody,
): Promise<AiLesson> {
  await ctx.db.transaction(async (tx) => {
    const row = await findLessonById(tx, id);
    if (!row) throw new AppError({ status: 404, code: 'not_found' });
    const values: Partial<InsertLesson> & { updatedAt: Date } = { updatedAt: new Date() };
    if (body.taskKey !== undefined) values.taskKey = body.taskKey;
    if (body.summary !== undefined) values.summary = body.summary;
    if (body.instruction !== undefined) values.instruction = body.instruction;
    if (body.enabled !== undefined) values.enabled = body.enabled;
    if (body.sourceInteractionId !== undefined) {
      values.sourceInteractionId = body.sourceInteractionId;
    }
    await updateLessonRow(tx, id, values);
    await ctx.audit({
      action: 'ai.lesson.updated',
      entityType: 'ai_lesson',
      entityId: id,
      before: { taskKey: row.taskKey, summary: row.summary, enabled: row.enabled },
      after: {
        taskKey: values.taskKey ?? row.taskKey,
        summary: values.summary ?? row.summary,
        enabled: values.enabled ?? row.enabled,
      },
    });
  });
  return getAiLesson(ctx, id, ctx.db.write);
}

export async function deleteAiLesson(ctx: RequestContext, id: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const row = await findLessonById(tx, id);
    if (!row) throw new AppError({ status: 404, code: 'not_found' });
    await deleteLessonRow(tx, id);
    await ctx.audit({
      action: 'ai.lesson.deleted',
      entityType: 'ai_lesson',
      entityId: id,
      before: { taskKey: row.taskKey, summary: row.summary, enabled: row.enabled },
    });
  });
}
