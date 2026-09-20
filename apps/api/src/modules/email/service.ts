/**
 * Email module (spec §11.6): the test email that verifies a tenant's SMTP settings and the
 * `email_log` listing. Sending itself lives in `lib/mailer.ts` so every module shares it.
 */
import type { FastifyRequest } from 'fastify';

import type { Db } from '@mjolnir/db';
import type { EmailLogEntry } from '@mjolnir/schemas';

import { listEmailLog, toEmailLogEntry, type EmailLogFilters } from './repository.js';
import type { EmailLogQuery, TestEmailResult } from './schemas.js';
import { cursorCodec, type CursorCodec } from '../../lib/cursor.js';
import { sendEmail } from '../../lib/mailer.js';
import { findUserById } from '../auth/repository.js';
import { SMTP_VERIFIED_AT, writeSystemSetting } from '../settings/index.js';

export function emailLogCursor(secret: string): CursorCodec {
  return cursorCodec(secret, 'email_log');
}

interface LogCursor extends Record<string, string> {
  createdAt: string;
  id: string;
}

const isLogCursor = (value: unknown): value is LogCursor =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as LogCursor).createdAt === 'string' &&
  typeof (value as LogCursor).id === 'string';

export async function list(
  db: Db,
  codec: CursorCodec,
  query: EmailLogQuery,
): Promise<{ items: EmailLogEntry[]; nextCursor: string | null }> {
  const limit = query.limit ?? 50;
  const filters: EmailLogFilters = {};
  if (query.q !== undefined) filters.q = query.q;
  if (query.status !== undefined) filters.status = query.status;
  if (query.template !== undefined) filters.template = query.template;
  const after = query.cursor !== undefined ? codec.decode(query.cursor, isLogCursor) : undefined;
  const rows = await listEmailLog(db, filters, {
    limit,
    ...(after ? { after: { createdAt: new Date(after.createdAt), id: after.id } } : {}),
  });
  const items = rows.slice(0, limit).map(toEmailLogEntry);
  const last = items[items.length - 1];
  const nextCursor =
    rows.length > limit && last ? codec.encode({ createdAt: last.createdAt, id: last.id }) : null;
  return { items, nextCursor };
}

/**
 * Sends the `test` template over the tenant's own SMTP settings, ignoring the verified flag and
 * the platform fallback: the point is to prove those settings work. A successful send stores
 * `email.smtp.verified_at`, which enables the tenant SMTP for every other email (spec §11.6).
 * In the system tenant there are no tenant settings, so the platform SMTP is exercised instead.
 */
export async function sendTestEmail(request: FastifyRequest, to: string): Promise<TestEmailResult> {
  const ctx = request.ctx;
  const app = request.server;
  const sender =
    ctx.principal.kind === 'user'
      ? ((await findUserById(ctx.db.read, ctx.principal.id))?.email ?? ctx.principal.id)
      : ctx.principal.kind === 'api_key'
        ? `api key ${ctx.principal.id}`
        : ctx.principal.kind;
  const outcome = await sendEmail(
    { mailers: app.mailers, config: app.apiConfig.config },
    ctx,
    {
      to,
      template: 'test',
      locale: ctx.locale,
      params: { sender },
      ...(ctx.tenant.isSystem ? {} : { force: 'tenant' }),
    },
  );
  let verifiedAt: string | null = null;
  if (outcome.status === 'sent' && outcome.source === 'tenant') {
    verifiedAt = new Date().toISOString();
    await writeSystemSetting(request, SMTP_VERIFIED_AT, verifiedAt);
  }
  return {
    status: outcome.status,
    source: outcome.source,
    providerMessageId: outcome.providerMessageId,
    error: outcome.error,
    verifiedAt,
  };
}
