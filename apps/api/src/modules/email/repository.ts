/** `email_log` reads (spec §11.6); rows are inserted by `sendEmail()` in `lib/mailer.ts`. */
import { and, desc, eq, like, lt, or } from 'drizzle-orm';

import type { Db } from '@mjolnir/db';
import { emailLog } from '@mjolnir/db/schema/tenant';
import { ilike } from '@mjolnir/db/sql';
import type { EmailLogEntry } from '@mjolnir/schemas';

import { iso, isoOrNull } from '../../lib/schemas.js';
import { escapeLike } from '../files/repository.js';

export type EmailLogRow = typeof emailLog.$inferSelect;

export function toEmailLogEntry(row: EmailLogRow): EmailLogEntry {
  return {
    id: row.id,
    to: row.to,
    subject: row.subject,
    template: row.template,
    locale: row.locale,
    status: row.status,
    providerMessageId: row.providerMessageId,
    error: row.error,
    createdAt: iso(row.createdAt),
    sentAt: isoOrNull(row.sentAt),
  };
}

export interface EmailLogFilters {
  q?: string;
  status?: EmailLogRow['status'];
  template?: string;
}

export interface EmailLogPage {
  /** Exclusive: rows strictly before `(createdAt, id)` in the `createdAt desc, id desc` order. */
  after?: { createdAt: Date; id: string };
  limit: number;
}


/** Returns up to `limit + 1` rows so the caller knows whether a next page exists. */
export async function listEmailLog(
  db: Db,
  filters: EmailLogFilters,
  page: EmailLogPage,
): Promise<EmailLogRow[]> {
  const pattern = filters.q !== undefined ? `%${escapeLike(filters.q)}%` : undefined;
  const conditions = [
    pattern !== undefined
      ? or(like(emailLog.to, pattern), ilike(emailLog.subject, pattern))
      : undefined,
    filters.status !== undefined ? eq(emailLog.status, filters.status) : undefined,
    filters.template !== undefined ? eq(emailLog.template, filters.template) : undefined,
    page.after !== undefined
      ? or(
          lt(emailLog.createdAt, page.after.createdAt),
          and(eq(emailLog.createdAt, page.after.createdAt), lt(emailLog.id, page.after.id)),
        )
      : undefined,
  ];
  return db
    .select()
    .from(emailLog)
    .where(and(...conditions))
    .orderBy(desc(emailLog.createdAt), desc(emailLog.id))
    .limit(page.limit + 1);
}
