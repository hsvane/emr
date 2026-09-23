/**
 * Publishing service (spec §13.7, §13.8)
 *
 * - Posts CRUD with targets (one row per channel)
 * - Author-time validation: channel state, media policy per target type (acceptance criterion 3)
 * - Publish now / schedule / cancel / retry, all transitioning `social_posts.status`
 *   `draft → scheduled → publishing → published | partially_failed | failed`
 * - Delete with best-effort remote deletion per published target
 *
 * Status is finalized by the `publishing.publish` job (`finalizePostStatus`), never by a route.
 */

import sharp from 'sharp';

import type { Db } from '@mjolnir/db';
import { newId } from '@mjolnir/db';
import { defaultMetaMediaPolicy } from '@mjolnir/integrations';
import type { MediaAsset, MediaPolicyViolation, PublishingTargetType } from '@mjolnir/integrations';

import {
  deletePost as deletePostRow,
  deleteTargetsNotIn,
  getPostById,
  insertPost,
  insertTargets,
  listPostsPage,
  listTargetsByPost,
  listTargetsByPosts,
  resetTargets,
  updatePost as updatePostRow,
  type PostFilters,
  type PostRow,
  type PostStatus,
  type PostTargetRow,
  type PostTargetWithChannel,
} from './repository.js';
import type { RequestContext } from '../../lib/context.js';
import type { CursorCodec, CursorPayload } from '../../lib/cursor.js';
import { cursorCodec } from '../../lib/cursor.js';
import { t } from '../../lib/i18n.js';
import { AppError, type FieldError, type MessageParams } from '../../lib/problem.js';
import { relativeKey } from '../../lib/storage.js';
import { findFileById, type FileRow } from '../files/repository.js';
import { getChannelById, type ChannelRow } from '../integrations/repository.js';

/** Instagram carousels hold 2-10 items (spec §13.7). */
export const INSTAGRAM_MAX_ITEMS = 10;
/** Only images below this size are probed for dimensions at validation time. */
const DIMENSION_PROBE_MAX_BYTES = 20 * 1024 * 1024;

export interface PostWithTargets {
  post: PostRow;
  targets: PostTargetWithChannel[];
}

export interface PostIssue {
  channelId?: string;
  fileId?: string;
  code: string;
  params?: MessageParams;
  message: string;
}

// --- Cursor ----------------------------------------------------------------

interface PostCursor extends CursorPayload {
  createdAt: string;
  id: string;
}

const isPostCursor = (value: unknown): value is PostCursor =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as PostCursor).createdAt === 'string' &&
  typeof (value as PostCursor).id === 'string' &&
  !Number.isNaN(Date.parse((value as PostCursor).createdAt));

export function postCursor(secret: string): CursorCodec {
  return cursorCodec(secret, 'posts');
}

// --- Helpers ---------------------------------------------------------------

const URL_RE = /https?:\/\/[^\s<>"')\]]+/i;

/**
 * The first URL in the body doubles as the Facebook `link` (and the panel's link preview):
 * `social_posts` has no `link` column by design (spec §7.5), the body is the single source.
 */
export function extractLink(body: string | null | undefined): string | undefined {
  if (!body) return undefined;
  const match = URL_RE.exec(body);
  return match ? match[0] : undefined;
}

export function mediaKind(mime: string): 'image' | 'video' | 'other' {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  return 'other';
}

/**
 * Which Meta target type each media item is validated (and published) as, given the channel and
 * the whole media set: Instagram single video → Reel, 2-10 items → carousel, else feed.
 */
export function targetTypeFor(
  channelType: ChannelRow['type'],
  files: FileRow[],
): PublishingTargetType {
  if (channelType === 'facebook') return 'facebook_feed';
  if (files.length > 1) return 'instagram_carousel_item';
  const only = files[0];
  if (only && mediaKind(only.mime) === 'video') return 'instagram_reel';
  return 'instagram_feed';
}

function assertStatus(post: PostRow, allowed: PostStatus[]): void {
  if (!allowed.includes(post.status)) {
    throw new AppError({
      status: 409,
      code: 'post_status_conflict',
      detailKey: 'post_status_conflict',
      detailParams: { status: post.status, allowed: allowed.join(', ') },
    });
  }
}

function uniq(ids: string[]): string[] {
  return [...new Set(ids)];
}

// --- Read ------------------------------------------------------------------

export async function listPosts(
  db: Db,
  codec: CursorCodec,
  filters: {
    status?: PostStatus;
    channel?: string;
    from?: string;
    to?: string;
    cursor?: string;
    limit?: number;
  },
): Promise<{ items: PostWithTargets[]; nextCursor: string | null }> {
  const limit = filters.limit ?? 25;
  const repoFilters: PostFilters = {};
  if (filters.status !== undefined) repoFilters.status = filters.status;
  if (filters.channel !== undefined) repoFilters.channel = filters.channel;
  if (filters.from !== undefined) repoFilters.from = new Date(filters.from);
  if (filters.to !== undefined) repoFilters.to = new Date(filters.to);

  const after =
    filters.cursor !== undefined ? codec.decode(filters.cursor, isPostCursor) : undefined;
  const rows = await listPostsPage(db, repoFilters, {
    limit,
    ...(after ? { after: { createdAt: new Date(after.createdAt), id: after.id } } : {}),
  });

  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > limit && last
      ? codec.encode({ createdAt: last.createdAt.toISOString(), id: last.id })
      : null;

  const targets = await listTargetsByPosts(
    db,
    page.map((p) => p.id),
  );
  const byPost = new Map<string, PostTargetWithChannel[]>();
  for (const target of targets) {
    const list = byPost.get(target.postId) ?? [];
    list.push(target);
    byPost.set(target.postId, list);
  }
  return { items: page.map((post) => ({ post, targets: byPost.get(post.id) ?? [] })), nextCursor };
}

export async function getPost(
  ctx: RequestContext,
  id: string,
  db: Db = ctx.db.read,
): Promise<PostWithTargets> {
  const post = await getPostById(db, id);
  if (!post) throw new AppError({ status: 404, code: 'not_found', detail: `post ${id}` });
  const targets = await listTargetsByPost(db, id);
  return { post, targets };
}

// --- Validation ------------------------------------------------------------

/** Streams an image out of storage and reads its dimensions; `undefined` when it cannot be probed. */
async function probeImage(
  ctx: RequestContext,
  file: FileRow,
): Promise<{ width: number; height: number } | undefined> {
  if (mediaKind(file.mime) !== 'image' || file.size > DIMENSION_PROBE_MAX_BYTES) return undefined;
  const key = relativeKey(ctx.tenant.id, file.storageKey);
  if (key === null) return undefined;
  try {
    const object = await ctx.storage.get(key);
    const chunks: Buffer[] = [];
    for await (const chunk of object.stream)
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const meta = await sharp(Buffer.concat(chunks)).metadata();
    if (meta.width && meta.height) {
      // Orientation 5-8 swap width and height once EXIF rotation is applied.
      const swapped = (meta.orientation ?? 1) >= 5;
      return swapped
        ? { width: meta.height, height: meta.width }
        : { width: meta.width, height: meta.height };
    }
  } catch (error) {
    ctx.log.warn({ err: error, fileId: file.id }, 'could not probe image dimensions');
  }
  return undefined;
}

function issue(
  ctx: RequestContext,
  code: string,
  params: MessageParams | undefined,
  where: { channelId?: string; fileId?: string },
): PostIssue {
  return {
    ...where,
    code,
    ...(params ? { params } : {}),
    message: t(ctx.locale, 'validation', code, params),
  };
}

/**
 * Validates a post against its targets: channel state, body/media presence, per-network item
 * rules and the media policy of each item's target type. Reported to the author, never at
 * publish time (acceptance criterion 3).
 *
 * `targets` defaults to every target of the post; `retry` passes only the failed ones.
 */
export async function validatePost(
  ctx: RequestContext,
  post: PostRow,
  targets: Array<Pick<PostTargetRow, 'channelId'>>,
  db: Db = ctx.db.read,
): Promise<PostIssue[]> {
  const issues: PostIssue[] = [];
  const body = post.body?.trim() ?? '';

  if (targets.length === 0) issues.push(issue(ctx, 'post.no_targets', undefined, {}));

  // Media files: every id must be a live file; unresolvable ones are reported and skipped.
  const files: FileRow[] = [];
  for (const fileId of post.media) {
    const file = await findFileById(db, fileId);
    if (!file || file.deletedAt) {
      issues.push(issue(ctx, 'post.media_not_found', undefined, { fileId }));
      continue;
    }
    if (mediaKind(file.mime) === 'other') {
      issues.push(
        issue(ctx, 'media.unsupported_format', { mimeType: file.mime, target: 'post' }, { fileId }),
      );
      continue;
    }
    files.push(file);
  }

  if (body === '' && files.length === 0) issues.push(issue(ctx, 'post.empty', undefined, {}));

  const assets = new Map<string, MediaAsset>();
  for (const file of files) {
    const probed = await probeImage(ctx, file);
    assets.set(file.id, { mimeType: file.mime, size: file.size, ...(probed ?? {}) });
  }

  const videos = files.filter((f) => mediaKind(f.mime) === 'video');

  for (const target of targets) {
    const channel = await getChannelById(db, target.channelId);
    const where = { channelId: target.channelId };
    if (!channel) {
      issues.push(issue(ctx, 'post.channel_not_found', undefined, where));
      continue;
    }
    if (channel.type !== 'facebook' && channel.type !== 'instagram') {
      issues.push(issue(ctx, 'post.channel_unsupported', { type: channel.type }, where));
      continue;
    }
    if (channel.status !== 'active') {
      issues.push(issue(ctx, 'post.channel_inactive', { status: channel.status }, where));
      continue;
    }

    if (channel.type === 'facebook') {
      if (videos.length > 1) issues.push(issue(ctx, 'post.too_many_videos', undefined, where));
      else if (videos.length === 1 && files.length > 1)
        issues.push(issue(ctx, 'post.mixed_media', undefined, where));
    } else {
      if (files.length === 0) issues.push(issue(ctx, 'post.media_required', undefined, where));
      if (files.length > INSTAGRAM_MAX_ITEMS) {
        issues.push(issue(ctx, 'post.too_many_items', { max: INSTAGRAM_MAX_ITEMS }, where));
      }
    }

    const targetType = targetTypeFor(channel.type, files);
    for (const file of files) {
      const asset = assets.get(file.id);
      if (!asset) continue;
      const violations: MediaPolicyViolation[] = defaultMetaMediaPolicy.validate(targetType, asset);
      for (const v of violations)
        issues.push(issue(ctx, v.code, v.params, { ...where, fileId: file.id }));
    }
  }

  return issues;
}

function issuesToFieldErrors(issues: PostIssue[]): FieldError[] {
  return issues.map((i) => {
    const path = i.channelId
      ? `targets.${i.channelId}${i.fileId ? `.${i.fileId}` : ''}`
      : i.fileId
        ? `media.${i.fileId}`
        : 'post';
    return { path, code: i.code, message: i.message, ...(i.params ? { params: i.params } : {}) };
  });
}

/** Throws `post_invalid` (422) with one field error per issue. */
export async function assertValid(
  ctx: RequestContext,
  post: PostRow,
  targets: Array<Pick<PostTargetRow, 'channelId'>>,
  db: Db = ctx.db.read,
): Promise<void> {
  const issues = await validatePost(ctx, post, targets, db);
  if (issues.length > 0) {
    throw new AppError({ status: 422, code: 'post_invalid', errors: issuesToFieldErrors(issues) });
  }
}

function assertFuture(scheduledAt: Date): void {
  if (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now()) {
    throw new AppError({ status: 422, code: 'scheduled_at_past' });
  }
}

// --- Mutations -------------------------------------------------------------

export interface CreatePostInput {
  body?: string;
  media?: string[];
  scheduledAt?: string;
  targets?: string[];
}

export async function createPost(
  ctx: RequestContext,
  input: CreatePostInput,
): Promise<PostWithTargets> {
  const id = newId();
  const media = uniq(input.media ?? []);
  const targetChannels = uniq(input.targets ?? []);
  const body = input.body?.trim() ? input.body : null;
  const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : null;

  await ctx.db.transaction(async (tx) => {
    await insertPost(tx, {
      id,
      authorId: ctx.principal.kind === 'user' ? ctx.principal.id : null,
      body,
      media,
      scheduledAt,
      status: 'draft',
    });
    await insertTargets(
      tx,
      targetChannels.map((channelId) => ({ id: newId(), postId: id, channelId })),
    );
    await ctx.audit({
      action: 'post.create',
      entityType: 'post',
      entityId: id,
      after: {
        body,
        media,
        scheduledAt: scheduledAt?.toISOString() ?? null,
        targets: targetChannels,
      },
    });
  });
  return getPost(ctx, id, ctx.db.write);
}

export interface UpdatePostInput {
  body?: string | null;
  media?: string[];
  scheduledAt?: string | null;
  targets?: string[];
}

/**
 * Editable while nothing has been published: `draft`, `scheduled` (re-validated, stays
 * scheduled) and `failed` (goes back to `draft`). Targets, when given, replace the current set;
 * rows on channels that stay keep their id.
 */
export async function updatePost(
  ctx: RequestContext,
  id: string,
  input: UpdatePostInput,
): Promise<PostWithTargets> {
  return ctx.db.transaction(async (tx) => {
    const { post, targets } = await getPost(ctx, id, tx);
    assertStatus(post, ['draft', 'scheduled', 'failed']);

    const patch: Parameters<typeof updatePostRow>[2] = {};
    if (input.body !== undefined) patch.body = input.body?.trim() ? input.body : null;
    if (input.media !== undefined) patch.media = uniq(input.media);
    if (input.scheduledAt !== undefined) {
      patch.scheduledAt = input.scheduledAt === null ? null : new Date(input.scheduledAt);
      if (post.status === 'scheduled' && patch.scheduledAt) assertFuture(patch.scheduledAt);
      if (post.status === 'scheduled' && patch.scheduledAt === null) patch.status = 'draft';
    }
    if (post.status === 'failed') patch.status = 'draft';

    let nextTargets: Array<Pick<PostTargetRow, 'channelId'>> = targets;
    if (input.targets !== undefined) {
      const keep = uniq(input.targets);
      const existing = new Set(targets.map((row) => row.channelId));
      await deleteTargetsNotIn(tx, id, keep);
      await insertTargets(
        tx,
        keep
          .filter((c) => !existing.has(c))
          .map((channelId) => ({ id: newId(), postId: id, channelId })),
      );
      nextTargets = keep.map((channelId) => ({ channelId }));
    }

    const next: PostRow = { ...post, ...patch };
    if (next.status === 'scheduled') await assertValid(ctx, next, nextTargets, tx);

    await updatePostRow(tx, id, patch);
    await ctx.audit({
      action: 'post.update',
      entityType: 'post',
      entityId: id,
      before: {
        body: post.body,
        media: post.media,
        scheduledAt: post.scheduledAt?.toISOString() ?? null,
        status: post.status,
      },
      after: {
        body: next.body,
        media: next.media,
        scheduledAt: next.scheduledAt?.toISOString() ?? null,
        status: next.status,
        ...(input.targets !== undefined ? { targets: uniq(input.targets) } : {}),
      },
    });
    return getPost(ctx, id, tx);
  });
}

/**
 * Deletes the post and asks each published target's provider to remove the remote post
 * (`publishing.delete`, best effort). Refused while a publish is in flight.
 */
export async function deletePost(ctx: RequestContext, id: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const { post, targets } = await getPost(ctx, id, tx);
    assertStatus(post, ['draft', 'scheduled', 'published', 'partially_failed', 'failed']);

    const remote = targets.filter((row) => row.status === 'published' && row.externalPostId);
    for (const target of remote) {
      await ctx.jobs.enqueue('publishing.delete', {
        tenantId: ctx.tenant.id,
        channelId: target.channelId,
        externalPostId: target.externalPostId as string,
      });
    }
    await deletePostRow(tx, id);
    await ctx.audit({
      action: 'post.delete',
      entityType: 'post',
      entityId: id,
      before: { status: post.status, remoteTargets: remote.map((row) => row.channelId) },
    });
  });
}

/**
 * Moves the post to `publishing` and enqueues one `publishing.publish` per target in `targetIds`,
 * deduplicated by target (`singletonKey`) so a double click or an overlapping scheduler tick never
 * queues the same target twice. Shared by publish-now, retry and the scheduler cron.
 */
export async function startPublishing(
  ctx: RequestContext,
  tx: Db,
  post: PostRow,
  targetIds: string[],
  action: 'post.publish' | 'post.retry' | 'post.scheduled_publish',
): Promise<void> {
  await resetTargets(tx, targetIds);
  await updatePostRow(tx, post.id, { status: 'publishing' });
  for (const targetId of targetIds) {
    await ctx.jobs.enqueue(
      'publishing.publish',
      { tenantId: ctx.tenant.id, postId: post.id, targetId },
      { singletonKey: `publishing.publish:${targetId}` },
    );
  }
  await ctx.audit({
    action,
    entityType: 'post',
    entityId: post.id,
    before: { status: post.status },
    after: { status: 'publishing', targets: targetIds },
  });
}

export async function publishNow(ctx: RequestContext, id: string): Promise<PostWithTargets> {
  return ctx.db.transaction(async (tx) => {
    const { post, targets } = await getPost(ctx, id, tx);
    assertStatus(post, ['draft', 'scheduled', 'failed']);
    await assertValid(ctx, post, targets, tx);
    await startPublishing(
      ctx,
      tx,
      post,
      targets.map((row) => row.id),
      'post.publish',
    );
    return getPost(ctx, id, tx);
  });
}

export async function schedulePost(
  ctx: RequestContext,
  id: string,
  scheduledAtIso: string,
): Promise<PostWithTargets> {
  const scheduledAt = new Date(scheduledAtIso);
  assertFuture(scheduledAt);
  return ctx.db.transaction(async (tx) => {
    const { post, targets } = await getPost(ctx, id, tx);
    assertStatus(post, ['draft', 'scheduled', 'failed']);
    await assertValid(ctx, { ...post, scheduledAt }, targets, tx);
    await updatePostRow(tx, id, { scheduledAt, status: 'scheduled' });
    await ctx.audit({
      action: 'post.schedule',
      entityType: 'post',
      entityId: id,
      before: { status: post.status, scheduledAt: post.scheduledAt?.toISOString() ?? null },
      after: { status: 'scheduled', scheduledAt: scheduledAt.toISOString() },
    });
    return getPost(ctx, id, tx);
  });
}

/** `scheduled → draft`; the scheduler only picks `scheduled` rows, so this alone prevents publication. */
export async function cancelPost(ctx: RequestContext, id: string): Promise<PostWithTargets> {
  return ctx.db.transaction(async (tx) => {
    const { post } = await getPost(ctx, id, tx);
    assertStatus(post, ['scheduled']);
    // The slot is dropped with the schedule; the composer starts from "now" again.
    await updatePostRow(tx, id, { status: 'draft', scheduledAt: null });
    await ctx.audit({
      action: 'post.cancel',
      entityType: 'post',
      entityId: id,
      before: { status: post.status, scheduledAt: post.scheduledAt?.toISOString() ?? null },
      after: { status: 'draft', scheduledAt: null },
    });
    return getPost(ctx, id, tx);
  });
}

/** Re-publishes only the failed targets (acceptance criterion 5); published ones are untouched. */
export async function retryPost(ctx: RequestContext, id: string): Promise<PostWithTargets> {
  return ctx.db.transaction(async (tx) => {
    const { post, targets } = await getPost(ctx, id, tx);
    assertStatus(post, ['failed', 'partially_failed']);
    const failed = targets.filter((row) => row.status === 'failed');
    if (failed.length === 0) {
      throw new AppError({
        status: 409,
        code: 'post_status_conflict',
        detailKey: 'post_no_failed_targets',
      });
    }
    await assertValid(ctx, post, failed, tx);
    await startPublishing(
      ctx,
      tx,
      post,
      failed.map((row) => row.id),
      'post.retry',
    );
    return getPost(ctx, id, tx);
  });
}

/**
 * Derives `social_posts.status` from its targets once a target settles: any pending/publishing
 * → `publishing`; all published → `published`; none published → `failed`; mixed →
 * `partially_failed`. Called by the publish job inside its own transaction.
 */
export async function finalizePostStatus(db: Db, postId: string): Promise<PostStatus | null> {
  const post = await getPostById(db, postId);
  if (!post) return null;
  const targets = await listTargetsByPost(db, postId);
  let next: PostStatus;
  if (targets.some((row) => row.status === 'pending' || row.status === 'publishing'))
    next = 'publishing';
  else if (targets.length > 0 && targets.every((row) => row.status === 'published'))
    next = 'published';
  else if (targets.every((row) => row.status === 'failed')) next = 'failed';
  else next = 'partially_failed';
  if (next !== post.status) await updatePostRow(db, postId, { status: next });
  return next;
}
