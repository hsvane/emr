/**
 * Health jobs (spec §12.6 day-one crons): the daily schema check logs every tenant whose
 * schema version lags the required one so operators notice before a rollout breaks them.
 */
import { listTenants, REQUIRED_TENANT_SCHEMA_VERSION } from '@mjolnir/db';

import { defineCron } from '../../lib/jobs-registry.js';

export const tenantSchemaCheck = defineCron({
  key: 'tenant.schema_check',
  scope: 'platform',
  queue: 'maintenance',
  schedule: '15 4 * * *',
  configurable: true,
  tenantAdjustable: false,
  description: 'Logs every tenant whose database schema is behind the required version.',
  async handler(ctx, run) {
    const rows = await listTenants(run.services.data.system.read);
    const behind = rows.filter((row) => row.schemaVersion < REQUIRED_TENANT_SCHEMA_VERSION);
    for (const row of behind) {
      ctx.log.warn(
        { tenantId: row.id, tenantSlug: row.slug, schemaVersion: row.schemaVersion },
        'tenant schema behind',
      );
    }
    ctx.log.info({ tenants: rows.length, behind: behind.length }, 'tenant schema check done');
  },
});

export default { crons: [tenantSchemaCheck] };
