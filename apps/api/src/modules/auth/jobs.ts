/**
 * Auth jobs (spec §12.6 day-one crons): expired sessions live in the session store, which is
 * platform-wide, so the cleanup runs once as a platform cron.
 */
import { defineCron } from '../../lib/jobs-registry.js';

export const sessionsCleanup = defineCron({
  key: 'sessions.cleanup',
  scope: 'platform',
  queue: 'maintenance',
  schedule: '@hourly',
  configurable: true,
  tenantAdjustable: false,
  description: 'Removes sessions past their idle or absolute expiry.',
  async handler(ctx, run) {
    const store = run.services.stores.sessions;
    if (!store) return;
    const removed = await store.deleteExpired(new Date());
    ctx.log.info({ removed }, 'expired sessions removed');
  },
});

export default { crons: [sessionsCleanup] };
