/**
 * Files and media (spec §11.5). Uploads are validated by magic bytes against an allowlist, images
 * are re-encoded (which drops metadata), content is hashed so identical uploads share one object,
 * and rows are soft-deleted for `PURGE_AFTER_DAYS` before `purgeDeletedFiles` removes the objects.
 * URLs come from the driver (`s3` pre-signs) or from `/files/<token>` served by the API (`local`).
 */
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

import type { MultipartFile } from '@fastify/multipart';
import { Value } from '@sinclair/typebox/value';
import type { FastifyRequest } from 'fastify';
import { fileTypeFromBuffer } from 'file-type';
import type { Logger } from 'pino';
import sharp from 'sharp';

import type { MjolnirConfig } from '@mjolnir/config';
import { hmac, timingSafeEqual } from '@mjolnir/crypto';
import { newId, type Db } from '@mjolnir/db';
import type { FileRecord } from '@mjolnir/schemas';
import { ObjectNotFoundError, type StorageDriver } from '@mjolnir/storage';

import {
  deleteFileRow,
  findFileById,
  findLiveBySha256,
  insertFile,
  isStorageKeyShared,
  listFiles,
  listPurgeable,
  softDeleteFile,
  toFileRecord,
  updateVisibility,
  type FileFilters,
  type FileRow,
} from './repository.js';
import { UploadFields, type Disposition, type FileListQuery, type FileUrl } from './schemas.js';
import type { RequestContext } from '../../lib/context.js';
import { cursorCodec, type CursorCodec } from '../../lib/cursor.js';
import { AppError } from '../../lib/problem.js';
import { iso } from '../../lib/schemas.js';
import { relativeKey } from '../../lib/storage.js';

/** Soft-deleted files stay restorable this long before the purge removes their objects. */
export const PURGE_AFTER_DAYS = 30;
const MB = 1024 * 1024;
/**
 * Hard ceiling of the multipart parser, the largest `platform.storage.max_upload_mb` accepts;
 * the effective limit is applied per request (`maxUploadBytes`).
 */
export const MAX_UPLOAD_CEILING_BYTES = 10_240 * MB;
/** Pre-signed S3 URLs cannot outlive 7 days; public files renew through `/v1/files/:id/url`. */
const S3_PUBLIC_TTL_SECONDS = 7 * 24 * 3600;
/** Served as an attachment whatever the caller asks, so they never run in the panel's origin. */
const ATTACHMENT_ONLY = new Set(['image/svg+xml', 'text/html', 'application/pdf']);

/** Types recognised by their magic bytes (`file-type`); the detected type wins over the claim. */
const BINARY_ALLOWLIST = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'application/zip',
  'audio/mpeg',
  'video/mp4',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);
/** Text types have no magic bytes: the claim is accepted only for valid UTF-8 without NUL bytes. */
const TEXT_ALLOWLIST = new Set([
  'text/plain',
  'text/csv',
  'text/markdown',
  'text/html',
  'application/json',
  'image/svg+xml',
]);
/** Images re-encoded with `sharp`, which strips EXIF, ICC and XMP metadata. */
const REENCODE: Record<string, 'png' | 'jpeg' | 'gif' | 'webp'> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

const utf8 = new TextDecoder('utf-8', { fatal: true });

function isText(buffer: Buffer): boolean {
  if (buffer.includes(0)) return false;
  try {
    utf8.decode(buffer);
    return true;
  } catch {
    return false;
  }
}

const unsupported = (detail: string) =>
  new AppError({ status: 415, code: 'unsupported_media_type', detail });

/**
 * Returns the MIME type to store, or throws 415. `claimed` is the client's `Content-Type` of the
 * part; it is only trusted for text types, and only after the content passes as text.
 */
export async function detectMime(buffer: Buffer, claimed: string): Promise<string> {
  const detected = await fileTypeFromBuffer(buffer);
  if (detected) {
    if (!BINARY_ALLOWLIST.has(detected.mime)) throw unsupported(detected.mime);
    return detected.mime;
  }
  const type = claimed.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!TEXT_ALLOWLIST.has(type)) throw unsupported(type || 'unknown');
  if (!isText(buffer)) throw unsupported(`${type} (binary content)`);
  if (type === 'image/svg+xml' && !/<svg[\s>]/i.test(buffer.toString('utf8', 0, 4096))) {
    throw unsupported('image/svg+xml (no <svg> element)');
  }
  return type;
}

/** Re-encodes raster images through `sharp` (applying EXIF orientation, dropping metadata). */
export async function normalizeImage(buffer: Buffer, mime: string): Promise<Buffer> {
  const format = REENCODE[mime];
  if (!format) return buffer;
  try {
    return await sharp(buffer, { animated: format === 'gif' || format === 'webp' })
      .rotate()
      .toFormat(format)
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

/** Keeps a readable basename (spec §11.5): one storage segment, at most 100 characters. */
export function sanitizeName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const cleaned = base
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[.-]+/, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 100)
    .replace(/[.-]+$/, '');
  return cleaned || 'file';
}

export function filesCursor(secret: string): CursorCodec {
  return cursorCodec(secret, 'files');
}

interface FileCursor extends Record<string, string> {
  createdAt: string;
  id: string;
}

const isFileCursor = (value: unknown): value is FileCursor =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as FileCursor).createdAt === 'string' &&
  typeof (value as FileCursor).id === 'string' &&
  !Number.isNaN(Date.parse((value as FileCursor).createdAt));

export async function list(
  db: Db,
  codec: CursorCodec,
  query: FileListQuery,
): Promise<{ items: FileRecord[]; nextCursor: string | null }> {
  const limit = query.limit ?? 50;
  const filters: FileFilters = {};
  if (query.q !== undefined) filters.q = query.q;
  if (query.mime !== undefined) filters.mime = query.mime;
  if (query.visibility !== undefined) filters.visibility = query.visibility;
  if (query.ownerId !== undefined) filters.ownerId = query.ownerId;
  if (query.includeDeleted) filters.includeDeleted = true;
  const after = query.cursor !== undefined ? codec.decode(query.cursor, isFileCursor) : undefined;
  const rows = await listFiles(db, filters, {
    limit,
    ...(after ? { after: { createdAt: new Date(after.createdAt), id: after.id } } : {}),
  });
  const items = rows.slice(0, limit).map(toFileRecord);
  const last = items[items.length - 1];
  const nextCursor =
    rows.length > limit && last ? codec.encode({ createdAt: last.createdAt, id: last.id }) : null;
  return { items, nextCursor };
}

async function rowOr404(db: Db, id: string): Promise<FileRow> {
  const row = await findFileById(db, id);
  if (!row) throw new AppError({ status: 404, code: 'not_found', detail: `file ${id}` });
  return row;
}

export async function get(ctx: RequestContext, id: string): Promise<FileRecord> {
  return toFileRecord(await rowOr404(ctx.db.read, id));
}

/** `visibility` from the multipart fields; validated like a body. */
function uploadFields(part: MultipartFile): { visibility: FileRow['visibility'] } {
  const raw: Record<string, unknown> = {};
  for (const [name, field] of Object.entries(part.fields)) {
    const single = Array.isArray(field) ? field[0] : field;
    if (single?.type === 'field') raw[name] = single.value;
  }
  const errors = [...Value.Errors(UploadFields, raw)].map((error) => ({
    path: `/body${error.path}`,
    code: 'invalid',
    message: error.message,
  }));
  if (errors.length > 0) throw new AppError({ status: 422, code: 'validation_failed', errors });
  const fields = raw as { visibility?: FileRow['visibility'] };
  return { visibility: fields.visibility ?? 'private' };
}

/** Effective upload limit: the tenant setting bounded by `platform.storage.max_upload_mb`. */
export async function maxUploadBytes(ctx: RequestContext, config: MjolnirConfig): Promise<number> {
  const settingMb = await ctx.settings.get<number>('files.max_upload_mb');
  return Math.min(settingMb, config.STORAGE_MAX_UPLOAD_MB) * MB;
}

const tooLarge = (maxBytes: number) =>
  new AppError({ status: 413, code: 'payload_too_large', detail: `limit ${maxBytes / MB} MB` });

/** Reads the single `file` part of a multipart request into memory; 400/413/415 on bad input. */
export async function readUpload(
  request: FastifyRequest,
  maxBytes: number,
): Promise<{ part: MultipartFile; buffer: Buffer }> {
  let part: MultipartFile | undefined;
  let buffer: Buffer;
  try {
    part = await request.file({ limits: { fileSize: maxBytes, files: 1, fields: 8 } });
    if (!part)
      throw new AppError({ status: 400, code: 'bad_request', detail: 'file part missing' });
    buffer = await part.toBuffer();
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (
      code === 'FST_REQ_FILE_TOO_LARGE' ||
      code === 'FST_FILES_LIMIT' ||
      code === 'FST_PARTS_LIMIT'
    ) {
      throw tooLarge(maxBytes);
    }
    if (code === 'FST_INVALID_MULTIPART_CONTENT_TYPE') {
      throw new AppError({
        status: 415,
        code: 'unsupported_media_type',
        detail: 'multipart/form-data expected',
      });
    }
    throw err;
  }
  if (buffer.length === 0) {
    throw new AppError({ status: 400, code: 'bad_request', detail: 'empty file' });
  }
  return { part, buffer };
}

export interface StoreContentInput {
  /** Already validated and normalized bytes. */
  content: Buffer;
  mime: string;
  originalName: string;
  visibility: FileRow['visibility'];
  maxBytes: number;
}

/**
 * Writes the `files` row (deduplicated by hash, audited) and then the object. `within` runs in
 * the same transaction as the row, so a caller that links the file (a user's avatar) commits the
 * link and its audit entry atomically with the upload.
 */
export async function storeContent(
  ctx: RequestContext,
  input: StoreContentInput,
  within?: (tx: Db, row: FileRow) => Promise<void>,
): Promise<FileRow> {
  const { content, mime, originalName, visibility } = input;
  if (content.length > input.maxBytes) throw tooLarge(input.maxBytes);
  const sha256 = createHash('sha256').update(content).digest('hex');
  const ownerId = ctx.principal.kind === 'user' ? ctx.principal.id : null;

  // The row is written first so a crash between the two leaves a row whose object is missing
  // (served as 404) rather than an orphan object nobody can list or purge.
  const row = await ctx.db.transaction(async (tx) => {
    const existing = await findLiveBySha256(tx, sha256);
    const id = newId();
    const now = new Date();
    const storageKey =
      existing?.storageDriver === ctx.storage.kind
        ? existing.storageKey
        : ctx.storage.keyFor(
            `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${id}/${sanitizeName(originalName)}`,
          );
    const inserted = await insertFile(tx, {
      id,
      storageDriver: ctx.storage.kind,
      storageKey,
      originalName,
      mime,
      size: content.length,
      sha256,
      visibility,
      ownerId,
    });
    await ctx.audit({
      action: 'files.upload',
      entityType: 'file',
      entityId: id,
      after: {
        originalName,
        mime,
        size: content.length,
        sha256,
        visibility,
        deduplicated: storageKey === existing?.storageKey,
      },
    });
    if (within) await within(tx, inserted);
    return inserted;
  });

  const key = relativeKey(ctx.tenant.id, row.storageKey);
  if (key === null) throw new Error(`file ${row.id} has a key outside the tenant prefix`);
  if (!(await ctx.storage.exists(key))) {
    await ctx.storage.put(key, Readable.from(content), { contentType: mime, size: content.length });
  }
  return row;
}

export async function upload(request: FastifyRequest, config: MjolnirConfig): Promise<FileRecord> {
  const ctx = request.ctx;
  const maxBytes = await maxUploadBytes(ctx, config);
  const { part, buffer } = await readUpload(request, maxBytes);
  const { visibility } = uploadFields(part);
  const mime = await detectMime(buffer, part.mimetype);
  const content = await normalizeImage(buffer, mime);
  const row = await storeContent(ctx, {
    content,
    mime,
    originalName: (part.filename || 'file').slice(0, 255),
    visibility,
    maxBytes,
  });
  return toFileRecord(row);
}

export async function setVisibility(
  ctx: RequestContext,
  id: string,
  visibility: FileRow['visibility'],
): Promise<FileRecord> {
  const row = await ctx.db.transaction(async (tx) => {
    const before = await rowOr404(tx, id);
    if (before.deletedAt)
      throw new AppError({ status: 404, code: 'not_found', detail: `file ${id}` });
    if (before.visibility !== visibility) {
      await updateVisibility(tx, id, visibility);
      await ctx.audit({
        action: 'files.update',
        entityType: 'file',
        entityId: id,
        before: { visibility: before.visibility },
        after: { visibility },
      });
    }
    return { ...before, visibility };
  });
  return toFileRecord(row);
}

export async function remove(ctx: RequestContext, id: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    await rowOr404(tx, id);
    await softDeleteWithin(ctx, tx, id);
  });
}

/** Soft-deletes and audits inside the caller's transaction; a no-op when already deleted. */
export async function softDeleteWithin(ctx: RequestContext, tx: Db, id: string): Promise<void> {
  const row = await findFileById(tx, id);
  if (!row) return;
  const now = new Date();
  if (!(await softDeleteFile(tx, id, now))) return; // already deleted: idempotent
  await ctx.audit({
    action: 'files.delete',
    entityType: 'file',
    entityId: id,
    before: { originalName: row.originalName, mime: row.mime, size: row.size },
    after: { deletedAt: iso(now) },
  });
}

// --- URLs and serving ----------------------------------------------------------------------

export interface FileToken {
  tenantId: string;
  fileId: string;
  disposition: Disposition;
  /** Unix seconds; `null` for a public file, whose link stays valid while it is public. */
  expiresAt: number | null;
}

export interface FileTokenCodec {
  issue(token: FileToken): string;
  /** Null when the token is not ours; expiry is the caller's check. */
  parse(token: string): FileToken | null;
}

const SIGNATURE_LENGTH = 32;

/** Signed `/files/<token>` links (spec §11.5), scoped so they cannot be confused with other tokens. */
export function fileTokenCodec(secret: string): FileTokenCodec {
  const sign = (body: string) => hmac(secret, `files:${body}`).slice(0, SIGNATURE_LENGTH);
  return {
    issue(token) {
      const body = Buffer.from(
        JSON.stringify({
          t: token.tenantId,
          f: token.fileId,
          d: token.disposition,
          e: token.expiresAt,
        }),
        'utf8',
      ).toString('base64url');
      return `${body}.${sign(body)}`;
    },
    parse(token) {
      const dot = token.lastIndexOf('.');
      if (dot <= 0) return null;
      const body = token.slice(0, dot);
      if (!timingSafeEqual(token.slice(dot + 1), sign(body))) return null;
      let parsed: unknown;
      try {
        parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      } catch {
        return null;
      }
      if (typeof parsed !== 'object' || parsed === null) return null;
      const { t, f, d, e } = parsed as { t?: unknown; f?: unknown; d?: unknown; e?: unknown };
      if (typeof t !== 'string' || typeof f !== 'string') return null;
      if (d !== 'inline' && d !== 'attachment') return null;
      if (e !== null && typeof e !== 'number') return null;
      return { tenantId: t, fileId: f, disposition: d, expiresAt: e };
    },
  };
}

/** The disposition a file may be served with: some types are always attachments. */
export function effectiveDisposition(
  mime: string,
  requested: Disposition | undefined,
): Disposition {
  if (ATTACHMENT_ONLY.has(mime)) return 'attachment';
  return requested ?? 'inline';
}

export interface UrlDeps {
  config: MjolnirConfig;
  tokens: FileTokenCodec;
}

export function fileUrlDeps(config: MjolnirConfig): UrlDeps {
  return { config, tokens: fileTokenCodec(config.SECURITY_STATE_SECRET) };
}

export interface UrlForOpts {
  /**
   * Forces a real, short expiry regardless of `visibility` (spec §13.7 "temporary public media
   * URLs"): a Meta container fetch needs a fetchable URL for a possibly-private file without
   * flipping its `visibility` column. `serve()` only enforces `visibility === 'public'` when a
   * token has no expiry, so a real expiry here is what makes the link work for any file.
   * There is no revocation list in this token scheme; "revoked after publish" means minting a
   * fresh single-purpose link with a short TTL, never a persisted or reused one.
   */
  ttlSecondsOverride?: number;
}

export async function urlFor(
  ctx: RequestContext,
  deps: UrlDeps,
  id: string,
  requested: Disposition | undefined,
  opts?: UrlForOpts,
): Promise<FileUrl> {
  const row = await rowOr404(ctx.db.read, id);
  if (row.deletedAt) throw new AppError({ status: 404, code: 'not_found', detail: `file ${id}` });
  return signRow(ctx, deps, row, requested, opts);
}

/** A URL for a live row the caller already read (and scoped to the tenant through `ctx.db`). */
export async function signRow(
  ctx: RequestContext,
  deps: UrlDeps,
  row: FileRow,
  requested: Disposition | undefined,
  opts?: UrlForOpts,
): Promise<FileUrl> {
  const disposition = effectiveDisposition(row.mime, requested);
  const ttl = deps.config.STORAGE_SIGNED_URL_TTL_SECONDS;
  const key = relativeKey(ctx.tenant.id, row.storageKey);
  if (key === null) throw new Error(`file ${row.id} has a key outside the tenant prefix`);

  if (ctx.storage.kind === 's3' && row.storageDriver === 's3') {
    const expiresIn =
      opts?.ttlSecondsOverride ?? (row.visibility === 'public' ? S3_PUBLIC_TTL_SECONDS : ttl);
    const url = await ctx.storage.signedUrl(key, {
      expiresIn,
      disposition,
      filename: row.originalName,
      contentType: row.mime,
    });
    if (url) return { url, disposition, expiresAt: iso(new Date(Date.now() + expiresIn * 1000)) };
  }
  const expiresAt =
    opts?.ttlSecondsOverride !== undefined
      ? Math.floor(Date.now() / 1000) + opts.ttlSecondsOverride
      : row.visibility === 'public'
        ? null
        : Math.floor(Date.now() / 1000) + ttl;
  const token = deps.tokens.issue({
    tenantId: ctx.tenant.id,
    fileId: row.id,
    disposition,
    expiresAt,
  });
  return {
    url: `${deps.config.APP_API_URL.replace(/\/+$/, '')}/files/${token}`,
    disposition,
    expiresAt: expiresAt === null ? null : iso(new Date(expiresAt * 1000)),
  };
}

/** 1 h TTL for the temporary public media URLs the publishing pipeline hands to Meta (spec §13.7). */
export const PUBLISHING_MEDIA_URL_TTL_SECONDS = 3600;

export interface ServedFile {
  row: FileRow;
  stream: Readable;
  disposition: Disposition;
  cacheControl: string;
}

/** Resolves a `/files/<token>` request to a stream; every failure is a 404 so links leak nothing. */
export async function serve(
  db: Db,
  storage: StorageDriver,
  token: FileToken,
  now = new Date(),
): Promise<ServedFile> {
  const notFound = () => new AppError({ status: 404, code: 'invalid_token' });
  const row = await findFileById(db, token.fileId);
  if (!row || row.deletedAt) throw notFound();
  if (token.expiresAt === null) {
    if (row.visibility !== 'public') throw notFound();
  } else if (token.expiresAt * 1000 < now.getTime()) {
    throw notFound();
  }
  // The key must carry this tenant's prefix, whatever the row says: a row can only be reached
  // through the tenant database, but the check costs nothing and documents the invariant.
  if (relativeKey(token.tenantId, row.storageKey) === null) throw notFound();
  let object;
  try {
    object = await storage.get(row.storageKey);
  } catch (err) {
    if (err instanceof ObjectNotFoundError) throw notFound();
    throw err;
  }
  return {
    row,
    stream: object.stream,
    disposition: effectiveDisposition(row.mime, token.disposition),
    cacheControl: token.expiresAt === null ? 'public, max-age=3600' : 'private, no-store',
  };
}

/** `Content-Disposition` with an RFC 5987 filename; ASCII fallback for old clients. */
export function contentDisposition(disposition: Disposition, filename: string): string {
  const ascii = sanitizeName(filename);
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

// --- purge ----------------------------------------------------------------------------------

export interface PurgeOptions {
  db: Pick<RequestContext['db'], 'read' | 'transaction'>;
  storage: StorageDriver;
  log: Logger;
  now?: Date;
  batch?: number;
}

/**
 * Removes rows soft-deleted more than `PURGE_AFTER_DAYS` ago and their objects when no other row
 * shares them. Idempotent: a missing object counts as removed. Stage 5 schedules it as a cron.
 */
export async function purgeDeletedFiles(options: PurgeOptions): Promise<number> {
  const now = options.now ?? new Date();
  const before = new Date(now.getTime() - PURGE_AFTER_DAYS * 24 * 3600 * 1000);
  const rows = await listPurgeable(options.db.read, before, options.batch ?? 100);
  let purged = 0;
  for (const row of rows) {
    const shared = await options.db.transaction(async (tx) => {
      const stillShared = await isStorageKeyShared(tx, row.storageKey, row.id);
      await deleteFileRow(tx, row.id);
      return stillShared;
    });
    if (!shared) {
      try {
        await options.storage.delete(row.storageKey);
      } catch (err) {
        // The row is gone; log and move on so one bad object never blocks the batch.
        options.log.error(
          { err, fileId: row.id, key: row.storageKey },
          'file purge: object delete failed',
        );
      }
    }
    purged += 1;
  }
  return purged;
}
