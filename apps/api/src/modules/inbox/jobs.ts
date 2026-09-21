/**
 * Inbox jobs (spec §12.6, §13.6)
 *
 * - `inbox.export`: Export conversations and messages as CSV to storage
 */

import { Type } from '@sinclair/typebox';

import { exportConversations as exportConversationsService } from './service.js';
import type { RequestContext } from '../../lib/context.js';
import { defineTask } from '../../lib/jobs-registry.js';

export interface InboxExportParams extends Record<string, unknown> {
  from: string; // ISO datetime
  to: string; // ISO datetime
  channelId?: string; // Optional: filter by channel
}

const ExportParams = Type.Object({
  from: Type.String({ format: 'date-time' }),
  to: Type.String({ format: 'date-time' }),
  channelId: Type.Optional(Type.String()),
});

/**
 * Export conversations and messages to CSV
 * Creates a signed download URL in the result
 */
export const inboxExport = defineTask<InboxExportParams>({
  key: 'inbox.export',
  queue: 'tasks',
  paramsSchema: ExportParams,
  permission: 'inbox.read',
  schedulable: true,
  sideEffects: false,
  description: 'Export conversations and messages as CSV',
  async run(ctx: RequestContext, params: InboxExportParams, task) {
    ctx.log.debug({ params }, 'Exporting inbox');

    const exportParams: { from: string; to: string; channelId?: string } = {
      from: params.from,
      to: params.to,
      ...(params.channelId ? { channelId: params.channelId } : {}),
    };

    const { csv, rowCount } = await exportConversationsService(ctx, exportParams);
    const stamp = new Date(params.to).toISOString().slice(0, 10);
    const fileId = await task.storeResult(csv, {
      filename: `inbox-${stamp}.csv`,
      mimeType: 'text/csv',
    });

    return { rowCount, fileId };
  },
});

export default { tasks: [inboxExport] };
