/**
 * Audit jobs (spec §11.3, §12.6): the retention cron exports rows older than
 * `audit.retention_days` to storage and deletes them (the single sanctioned delete on
 * `audit_log`); the export task writes a range as CSV or JSON for the requester.
 */
import { Type } from '@sinclair/typebox';

import { listAuditEntries } from './repository.js';
import { exportExpiredAudit } from './retention.js';
import { defineCron, defineTask } from '../../lib/jobs-registry.js';

export const auditRetention = defineCron({
  key: 'audit.retention',
  scope: 'tenant',
  queue: 'maintenance',
  schedule: '0 3 * * *',
  configurable: true,
  tenantAdjustable: true,
  minIntervalMinutes: 60,
  description: 'Exports audit entries past the retention period to storage and removes them.',
  async handler(ctx) {
    const retentionDays = (await ctx.settings.get<number>('audit.retention_days')) ?? 365;
    const result = await exportExpiredAudit({
      db: ctx.db,
      storage: ctx.storage,
      log: ctx.log,
      retentionDays,
    });
    ctx.log.info(result, 'audit retention done');
  },
});

const ExportParams = Type.Object({
  from: Type.String({ format: 'date-time' }),
  to: Type.String({ format: 'date-time' }),
  format: Type.Union([Type.Literal('csv'), Type.Literal('json')], { default: 'csv' }),
});

const COLUMNS = [
  'id',
  'createdAt',
  'actorType',
  'actorId',
  'impersonatorId',
  'action',
  'entityType',
  'entityId',
  'ip',
  'requestId',
] as const;

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  // Neutralise spreadsheet formulas and quote the cell (spec §14 CSV injection).
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const auditExport = defineTask<{ from: string; to: string; format: 'csv' | 'json' }>({
  key: 'audit.export',
  queue: 'tasks',
  paramsSchema: ExportParams,
  permission: 'audit.read',
  schedulable: true,
  sideEffects: false,
  description: 'Exports the audit entries of a date range as a CSV or JSON file.',
  async run(ctx, params, task) {
    const from = new Date(params.from);
    const to = new Date(params.to);
    const format = params.format ?? 'csv';
    const lines: string[] = [];
    if (format === 'csv') lines.push(COLUMNS.join(','));
    let after: { createdAt: Date; id: string } | undefined;
    let count = 0;
    for (;;) {
      if (task.signal.aborted) throw new Error('cancelled');
      const rows = await listAuditEntries(
        ctx.db.read,
        { from, to },
        after ? { after, limit: 500 } : { limit: 500 },
      );
      const page = rows.slice(0, 500);
      for (const row of page) {
        lines.push(
          format === 'csv'
            ? COLUMNS.map((column) => csvCell(row[column])).join(',')
            : JSON.stringify(row),
        );
      }
      count += page.length;
      await task.progress(Math.min(99, count / 100), `${count} entries`);
      const last = page[page.length - 1];
      if (rows.length <= 500 || !last) break;
      after = { createdAt: new Date(last.createdAt), id: last.id };
    }
    const body = Buffer.from(lines.join('\n') + '\n', 'utf8');
    const stamp = to.toISOString().slice(0, 10);
    const fileId = await task.storeResult(body, {
      filename: `audit-${stamp}.${format}`,
      mimeType: format === 'csv' ? 'text/csv' : 'application/x-ndjson',
    });
    return { entries: count, fileId };
  },
});

export default { crons: [auditRetention], tasks: [auditExport] };
