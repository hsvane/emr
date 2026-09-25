/**
 * Profile pictures (spec §11.1). An avatar is a private `files` row owned by the uploader: the
 * upload must be a raster image (checked by magic bytes), is cropped to a square and re-encoded as
 * WebP (which also drops metadata), and is served through a signed, short-lived URL. Replacing or
 * removing an avatar soft-deletes the previous file, so the purge job reclaims its object.
 */
import type { FastifyRequest } from 'fastify';
import sharp from 'sharp';

import type { Db } from '@mjolnir/db';

import type { RequestContext } from '../../lib/context.js';
import { AppError } from '../../lib/problem.js';
import { findUserById, updateUser, type UserRow } from '../auth/repository.js';
import { findLiveFilesByIds } from '../files/repository.js';
import {
  detectMime,
  maxUploadBytes,
  readUpload,
  signRow,
  softDeleteWithin,
  storeContent,
  type UrlDeps,
} from '../files/service.js';

/** Raster types accepted as avatars; SVG is refused (it is only ever served as an attachment). */
const AVATAR_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
/** Side of the stored square, in pixels. */
const AVATAR_SIZE = 512;

/** Signed avatar URLs by user id, for the users that have a live avatar file. */
export async function avatarUrls(
  ctx: RequestContext,
  deps: UrlDeps,
  users: UserRow[],
): Promise<Map<string, string>> {
  const fileIds = [...new Set(users.flatMap((user) => user.avatarFileId ?? []))];
  const rows = await findLiveFilesByIds(ctx.db.read, fileIds);
  const urls = new Map<string, string>();
  await Promise.all(
    rows.map(async (row) => urls.set(row.id, (await signRow(ctx, deps, row, 'inline')).url)),
  );
  const byUser = new Map<string, string>();
  for (const user of users) {
    const url = user.avatarFileId ? urls.get(user.avatarFileId) : undefined;
    if (url) byUser.set(user.id, url);
  }
  return byUser;
}

export async function avatarUrlOf(
  ctx: RequestContext,
  deps: UrlDeps,
  user: UserRow,
): Promise<string | null> {
  if (!user.avatarFileId) return null;
  return (await avatarUrls(ctx, deps, [user])).get(user.id) ?? null;
}

/** Square WebP of `AVATAR_SIZE`, EXIF orientation applied, first frame only. */
async function toAvatar(buffer: Buffer, mime: string): Promise<Buffer> {
  try {
    return await sharp(buffer, { animated: false })
      .rotate()
      .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover' })
      .webp({ quality: 85 })
      .toBuffer();
  } catch (err) {
    throw new AppError({
      status: 415,
      code: 'unsupported_media_type',
      detail: `${mime} (corrupt image)`,
      cause: err,
    });
  }
}

async function userOr404(db: Db, id: string): Promise<UserRow> {
  const user = await findUserById(db, id);
  if (!user) throw new AppError({ status: 404, code: 'not_found' });
  return user;
}

/**
 * Stores the multipart `file` of the request as the avatar of `userId` and returns its URL. The
 * user is looked up before the body is read, so an id of another tenant is a 404 whatever the
 * payload.
 */
export async function setAvatar(
  request: FastifyRequest,
  deps: UrlDeps,
  userId: string,
): Promise<{ avatarUrl: string }> {
  const ctx = request.ctx;
  await userOr404(ctx.db.read, userId);
  const maxBytes = await maxUploadBytes(ctx, deps.config);
  const { part, buffer } = await readUpload(request, maxBytes);
  const mime = await detectMime(buffer, part.mimetype);
  if (!AVATAR_MIMES.has(mime)) {
    throw new AppError({ status: 415, code: 'unsupported_media_type', detail: mime });
  }
  const content = await toAvatar(buffer, mime);
  const file = await storeContent(
    ctx,
    { content, mime: 'image/webp', originalName: 'avatar.webp', visibility: 'private', maxBytes },
    async (tx, row) => {
      const user = await userOr404(tx, userId);
      await updateUser(tx, userId, { avatarFileId: row.id });
      if (user.avatarFileId) await softDeleteWithin(ctx, tx, user.avatarFileId);
      await ctx.audit({
        action: 'users.avatar.update',
        entityType: 'user',
        entityId: userId,
        before: { avatarFileId: user.avatarFileId },
        after: { avatarFileId: row.id },
      });
    },
  );
  return { avatarUrl: (await signRow(ctx, deps, file, 'inline')).url };
}

/** Removes the avatar of `userId`; a no-op (still 204) when there is none. */
export async function removeAvatar(ctx: RequestContext, userId: string): Promise<void> {
  await userOr404(ctx.db.read, userId);
  await ctx.db.transaction(async (tx) => {
    const user = await userOr404(tx, userId);
    if (!user.avatarFileId) return;
    await updateUser(tx, userId, { avatarFileId: null });
    await softDeleteWithin(ctx, tx, user.avatarFileId);
    await ctx.audit({
      action: 'users.avatar.remove',
      entityType: 'user',
      entityId: userId,
      before: { avatarFileId: user.avatarFileId },
      after: { avatarFileId: null },
    });
  });
}
