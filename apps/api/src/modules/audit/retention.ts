/**
 * Audit retention (spec §11.3): rows older than `audit.retention_days` are appended to the
 * tenant's storage as JSON lines under `audit/<yyyy-mm>.jsonl` and then deleted. Stage 5 runs it
 * as the tenant cron `audit.retention`; the on-demand export of a date range is its task type.
 *
 * Export happens before the delete, so a failure between the two can only duplicate lines in
 * the object on the next run, never lose an entry.
 */
import type { Logger } from 'pino';

import type { AuditEntry } from '@mjolnir/schemas';
import { ObjectNotFoundError } from '@mjolnir/storage';

import { deleteAuditEntries, insertAuditEntry, listExpiredAuditEntries } from './repository.js';
import type { RequestContext } from '../../lib/context.js';
import type { TenantStorage } from '../../lib/storage.js';

export interface RetentionOptions {
  db: Pick<RequestContext['db'], 'read' | 'transaction'>;
  storage: TenantStorage;
  log: Logger;
  /** Entries older than this many days are exported; `audit.retention_days` for the cron. */
  retentionDays: number;
  now?: Date;
  batch?: number;
}

export interface RetentionResult {
  exported: number;
  /** Storage keys (relative to the tenant prefix) the run appended to. */
  objects: string[];
}

export function auditExportKey(createdAt: string): string {
  return `audit/${createdAt.slice(0, 7)}.jsonl`;
}

async function readObject(storage: TenantStorage, key: string): Promise<Buffer> {
  try {
    const object = await storage.get(key);
    const chunks: Buffer[] = [];
    for await (const chunk of object.stream) chunks.push(Buffer.from(chunk as Buffer));
    return Buffer.concat(chunks);
  } catch (err) {
    if (err instanceof ObjectNotFoundError) return Buffer.alloc(0);
    throw err;
  }
}

/** Object stores cannot append, so the month file is read, extended and written back whole. */
async function appendLines(
  storage: TenantStorage,
  key: string,
  entries: AuditEntry[],
): Promise<void> {
  const existing = await readObject(storage, key);
  const lines = Buffer.from(
    entries.map((entry) => JSON.stringify(entry)).join('\n') + '\n',
    'utf8',
  );
  const body = Buffer.concat([existing, lines]);
  await storage.put(key, body, {
    contentType: 'application/x-ndjson',
    size: body.length,
    overwrite: true,
  });
}

export async function exportExpiredAudit(options: RetentionOptions): Promise<RetentionResult> {
  const now = options.now ?? new Date();
  const batch = options.batch ?? 500;
  const cutoff = new Date(now.getTime() - options.retentionDays * 24 * 3600 * 1000);
  const objects = new Set<string>();
  let exported = 0;
  for (;;) {
    const rows = await listExpiredAuditEntries(options.db.read, cutoff, batch);
    if (rows.length === 0) break;
    const byObject = new Map<string, AuditEntry[]>();
    for (const row of rows) {
      const key = auditExportKey(row.createdAt);
      byObject.set(key, [...(byObject.get(key) ?? []), row]);
    }
    for (const [key, entries] of byObject) {
      await appendLines(options.storage, key, entries);
      objects.add(key);
    }
    await options.db.transaction(async (tx) => {
      await deleteAuditEntries(
        tx,
        rows.map((row) => row.id),
      );
    });
    exported += rows.length;
    if (rows.length < batch) break;
  }
  if (exported > 0) {
    await options.db.transaction(async (tx) => {
      await insertAuditEntry(tx, {
        actorType: 'system',
        actorId: null,
        impersonatorId: null,
        action: 'audit.retention',
        entityType: 'audit_log',
        entityId: null,
        before: null,
        after: { exported, before: cutoff.toISOString(), objects: [...objects] },
        ip: null,
        userAgent: null,
        requestId: null,
      });
    });
    options.log.info({ exported, objects: [...objects] }, 'audit retention: entries exported');
  }
  return { exported, objects: [...objects] };
}
