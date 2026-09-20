/**
 * Files jobs (spec §11.5, §12.6): soft-deleted rows and their objects are purged after
 * `PURGE_AFTER_DAYS`.
 */
import { purgeDeletedFiles } from './service.js';
import { defineCron } from '../../lib/jobs-registry.js';

export const filesPurge = defineCron({
  key: 'files.purge',
  scope: 'tenant',
  queue: 'maintenance',
  schedule: '30 3 * * *',
  configurable: true,
  tenantAdjustable: true,
  minIntervalMinutes: 60,
  description: 'Removes files deleted more than thirty days ago and their stored objects.',
  async handler(ctx, run) {
    const purged = await purgeDeletedFiles({
      db: ctx.db,
      storage: run.services.storage,
      log: ctx.log,
    });
    ctx.log.info({ purged }, 'deleted files purged');
  },
});

export default { crons: [filesPurge] };
