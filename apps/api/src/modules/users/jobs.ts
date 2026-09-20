/**
 * Users tasks (spec §12.6 day-one tasks): `users.export` writes the directory as CSV for the
 * requester.
 */
import { Type } from '@sinclair/typebox';

import { listUsers } from './repository.js';
import { defineTask } from '../../lib/jobs-registry.js';

const ExportParams = Type.Object({
  status: Type.Optional(
    Type.Union([Type.Literal('active'), Type.Literal('invited'), Type.Literal('disabled')]),
  ),
});

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = value instanceof Date ? value.toISOString() : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const usersExport = defineTask<{ status?: 'active' | 'invited' | 'disabled' }>({
  key: 'users.export',
  queue: 'tasks',
  paramsSchema: ExportParams,
  permission: 'users.read',
  schedulable: true,
  sideEffects: false,
  description: 'Exports the user directory as a CSV file.',
  async run(ctx, params, task) {
    const lines = ['id,email,name,status,locale,createdAt'];
    let after: { createdAt: Date; id: string } | null = null;
    let count = 0;
    for (;;) {
      if (task.signal.aborted) throw new Error('cancelled');
      const page = await listUsers(
        ctx.db.read,
        params.status ? { status: params.status } : {},
        500,
        after,
      );
      for (const row of page.rows) {
        lines.push(
          [row.id, row.email, row.name, row.status, row.locale, row.createdAt]
            .map(csvCell)
            .join(','),
        );
      }
      count += page.rows.length;
      await task.progress(Math.min(99, count / 100), `${count} users`);
      if (!page.next) break;
      after = page.next;
    }
    const body = Buffer.from(lines.join('\n') + '\n', 'utf8');
    const fileId = await task.storeResult(body, {
      filename: `users-${new Date().toISOString().slice(0, 10)}.csv`,
      mimeType: 'text/csv',
    });
    return { users: count, fileId };
  },
});

export default { tasks: [usersExport] };
