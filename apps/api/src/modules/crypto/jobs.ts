/**
 * Encryption key rotation (spec §14.4). A platform admin retires a compromised or aging key by
 * adding a new one first (`SECURITY_ENCRYPTION_KEYS`, `SECURITY_ACTIVE_KEY_ID`) and then running
 * `crypto.rotate`, which re-encrypts every secret still on a retired key — tenant DSNs, settings,
 * MFA secrets, channel access tokens, across the system database and every tenant database — and
 * only then marks the old kid retired in `encryption_keys` metadata.
 *
 * Attribution: inside the system tenant, `ctx.audit()` uses the job's real triggering actor
 * (`job.actor`, captured at enqueue time). Per-tenant fan-out writes to another tenant's database
 * outside `ctx`, so those audit entries are written manually and attribute to `system` — `Task
 * Context` doesn't carry the triggering actor across tenants. This is a known limitation, not an
 * oversight; see the runbook.
 */
import { Type } from '@sinclair/typebox';

import { type KeyProvider } from '@mjolnir/crypto';
import {
  type Db,
  listTenants,
  rotateDbUrls,
  TenantUnavailableError,
  type TenantRow,
} from '@mjolnir/db';

import { ensureEncryptionKeyRow, listRetirableKeys, retireEncryptionKey } from './repository.js';
import { auditActor } from '../../lib/context.js';
import { defineTask } from '../../lib/jobs-registry.js';
import { AppError } from '../../lib/problem.js';
import { listRawSettings, rotateStoredValue, updateSettingValue } from '../../lib/settings.js';
import { listActiveTenants } from '../../lib/tenant-registry.js';
import { insertAuditEntry } from '../audit/repository.js';
import { rotateTotpSecret } from '../auth/mfa.js';
import { listMfaMethodsWithSecret, updateMfaMethod } from '../auth/repository.js';
import { listChannelsWithToken, rotateChannelAccessToken } from '../integrations/repository.js';
import { rotateAccessToken } from '../integrations/service.js';
import { updateTenantRow } from '../tenants/repository.js';

interface RotationCounts {
  settings: number;
  mfaMethods: number;
  channels: number;
}

/** Rotates every secret of one tenant database still on a retired key. */
async function rotateTenantSecrets(db: Db, keys: KeyProvider): Promise<RotationCounts> {
  const counts: RotationCounts = { settings: 0, mfaMethods: 0, channels: 0 };
  const now = new Date();

  for (const row of await listRawSettings(db)) {
    const rotated = rotateStoredValue(keys, row.key, row.value);
    if (!rotated) continue;
    await updateSettingValue(db, row.key, rotated, now);
    counts.settings += 1;
  }

  for (const method of await listMfaMethodsWithSecret(db)) {
    const rotated = rotateTotpSecret(keys, method);
    if (!rotated) continue;
    await updateMfaMethod(db, method.id, { secretEnc: rotated });
    counts.mfaMethods += 1;
  }

  for (const channel of await listChannelsWithToken(db)) {
    const rotated = rotateAccessToken(keys, channel);
    if (!rotated) continue;
    await rotateChannelAccessToken(db, channel.id, rotated);
    counts.channels += 1;
  }

  return counts;
}

export const cryptoRotate = defineTask({
  key: 'crypto.rotate',
  queue: 'tasks',
  paramsSchema: Type.Object({}),
  permission: 'platform.settings.write',
  schedulable: false,
  sideEffects: true,
  requiresStepUp: true,
  description:
    'Re-encrypts every stored secret still on a retired key (tenant DSNs, settings, MFA secrets, channel tokens) across the system database and every tenant database, then retires the old key once every tenant is covered.',
  async run(ctx, _params, task) {
    if (!ctx.tenant.isSystem) {
      throw new AppError({
        status: 403,
        code: 'forbidden',
        detail: 'crypto.rotate only runs against the system tenant',
      });
    }

    const keys = task.services.data.keys;
    const now = new Date();

    await ctx.db.transaction(async (tx) => {
      for (const kid of keys.kids()) {
        await ensureEncryptionKeyRow(tx, kid, now);
      }
    });
    await ctx.audit({
      action: 'crypto.rotate.bootstrap',
      entityType: 'encryption_key',
      after: { kids: keys.kids() },
    });
    await task.progress(5, 'encryption key metadata ready');

    const allTenantRows = await listTenants(ctx.db.read);
    let dsnRotated = 0;
    await ctx.db.transaction(async (tx) => {
      for (const row of allTenantRows) {
        const patch = rotateDbUrls(keys, row);
        if (!patch) continue;
        await updateTenantRow(tx, row.id, patch);
        dsnRotated += 1;
      }
    });
    if (dsnRotated > 0) {
      await ctx.audit({
        action: 'crypto.rotate.tenant_dsn',
        entityType: 'tenant',
        after: { rotated: dsnRotated },
      });
    }
    await task.progress(15, `${dsnRotated} tenant DSN(s) rotated`);

    const systemCounts = await ctx.db.transaction((tx) => rotateTenantSecrets(tx, keys));
    await ctx.audit({
      action: 'crypto.rotate.secrets',
      entityType: 'tenant',
      entityId: ctx.tenant.id,
      after: systemCounts,
    });
    await task.progress(30, `system tenant rotated: ${JSON.stringify(systemCounts)}`);

    const activeTenants = (
      await listActiveTenants({ data: task.services.data, stores: task.services.stores })
    ).filter((tenant) => !tenant.isSystem);

    const perTenant: Record<string, RotationCounts | { skipped: string }> = {};
    let processed = 0;
    for (const tenant of activeTenants) {
      if (task.signal.aborted) throw new Error('cancelled');
      try {
        task.services.data.tenants.gate(tenant);
        const router = await task.services.data.tenants.routerFor(tenant);
        const counts = await router.transaction((tx) => rotateTenantSecrets(tx, keys));
        perTenant[tenant.id] = counts;
        // Attributes to `system`, not the real triggering user: see the module doc comment.
        await insertAuditEntry(router.write, {
          ...auditActor(ctx.principal),
          action: 'crypto.rotate.secrets',
          entityType: 'tenant',
          entityId: tenant.id,
          before: null,
          after: counts,
          ip: null,
          userAgent: null,
          requestId: ctx.requestId,
        });
      } catch (err) {
        if (!(err instanceof TenantUnavailableError)) throw err;
        perTenant[tenant.id] = { skipped: err.reason };
        task.log.warn({ tenantId: tenant.id, reason: err.reason }, 'crypto.rotate: tenant skipped');
      }
      processed += 1;
      await task.progress(
        30 + Math.round((processed / Math.max(activeTenants.length, 1)) * 60),
        `tenant ${tenant.slug} rotated`,
      );
    }

    const nonSystemTenants = allTenantRows.filter(
      (row: TenantRow) => !row.isSystem && row.status !== 'deleted',
    );
    const coveredIds = new Set(
      Object.entries(perTenant)
        .filter(([, value]) => !('skipped' in value))
        .map(([id]) => id),
    );
    const uncovered = nonSystemTenants.filter((row) => !coveredIds.has(row.id));

    const retiredKids: string[] = [];
    if (uncovered.length === 0) {
      const retirable = await listRetirableKeys(ctx.db.read, keys.activeKid);
      await ctx.db.transaction(async (tx) => {
        for (const row of retirable) {
          await retireEncryptionKey(tx, row.kid, null, now);
          retiredKids.push(row.kid);
        }
      });
      if (retiredKids.length > 0) {
        await ctx.audit({
          action: 'crypto.rotate.retire',
          entityType: 'encryption_key',
          after: { retiredKids },
        });
      }
    }
    await task.progress(
      100,
      uncovered.length === 0
        ? `${retiredKids.length} key(s) retired`
        : `${uncovered.length} tenant(s) not covered; retirement skipped`,
    );

    return {
      dsnRotated,
      systemTenant: systemCounts,
      tenants: perTenant,
      retiredKids,
      uncoveredTenantIds: uncovered.map((row) => row.id),
    };
  },
});

export default { crons: [], tasks: [cryptoRotate] };
