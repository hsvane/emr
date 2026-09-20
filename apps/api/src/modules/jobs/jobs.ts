/**
 * Housekeeping of the jobs module itself (spec §12.6): the tenant history cleanup trims
 * `cron_runs` and finished `tasks` (soft-deleting their result files) past
 * `jobs.history_retention_days`; the platform cache cleanup drops expired rows of the SQL cache
 * store, which has no TTL of its own.
 */
import { JOBS_DEFAULTS } from '@mjolnir/schemas';

import { deleteCronRunsBefore, deleteTasks, listFinishedTasksBefore } from './repository.js';
import { platformSetting } from './service.js';
import { defineCron } from '../../lib/jobs-registry.js';
import { cleanupExpiredCache } from '../../stores/cache-store.js';
import { softDeleteFile } from '../files/repository.js';

export const historyCleanup = defineCron({
  key: 'jobs.history_cleanup',
  scope: 'tenant',
  queue: 'maintenance',
  schedule: '45 3 * * *',
  configurable: true,
  tenantAdjustable: false,
  description: 'Removes cron runs and finished tasks older than the platform retention period.',
  async handler(ctx, run) {
    const days =
      (await platformSetting<number | null>(run.services, 'jobs.history_retention_days')) ??
      JOBS_DEFAULTS.history_retention_days;
    const cutoff = new Date(Date.now() - days * 24 * 3600 * 1000);
    const runs = await deleteCronRunsBefore(ctx.db.write, cutoff);
    let tasks = 0;
    for (;;) {
      if (run.signal.aborted) break;
      const finished = await listFinishedTasksBefore(ctx.db.read, cutoff);
      if (finished.length === 0) break;
      await ctx.db.transaction(async (tx) => {
        const now = new Date();
        for (const task of finished) {
          if (task.resultFileId) await softDeleteFile(tx, task.resultFileId, now);
        }
        await deleteTasks(
          tx,
          finished.map((task) => task.id),
        );
      });
      tasks += finished.length;
      if (finished.length < 500) break;
    }
    ctx.log.info({ cutoff, runs, tasks }, 'jobs history trimmed');
  },
});

export const cacheCleanup = defineCron({
  key: 'cache.cleanup',
  scope: 'platform',
  queue: 'maintenance',
  schedule: '@hourly',
  configurable: true,
  tenantAdjustable: false,
  description: 'Removes expired entries of the SQL cache store.',
  async handler(ctx, run) {
    if (run.services.stores.backend !== 'sql') return;
    const removed = await cleanupExpiredCache(run.services.data.system.write, new Date());
    ctx.log.info({ removed }, 'expired cache entries removed');
  },
});

export default { crons: [historyCleanup, cacheCleanup] };
