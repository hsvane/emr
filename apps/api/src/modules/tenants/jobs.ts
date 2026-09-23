/**
 * Tenant provisioning, migration and deprovisioning (spec §6.5). The three jobs run under the
 * **system** tenant with `targetTenantId` in the payload: the runtime drops jobs whose own
 * tenant is `provisioning`, and the target is exactly that. Tenant-side work (seed, owner
 * invitation) goes through `job.contextFor(record)` so it carries a real tenant `ctx`.
 *
 * Provisioning is resumable: each run records the step it is on in `tenant_migration_runs`
 * (`kind = provision`) and a retry starts from the step that failed. Every step is idempotent.
 */
import { eq } from 'drizzle-orm';

import { sha256 } from '@mjolnir/crypto';
import {
  REQUIRED_TENANT_SCHEMA_VERSION,
  createManagedDatabase,
  decryptDbUrls,
  dropManagedDatabase,
  encryptDbUrl,
  managedDatabaseName,
  migrateTenantDatabase,
  resetManagedPassword,
  seedTenantDatabase,
  toTenantRecord,
  type AdminOptions,
} from '@mjolnir/db';
import { tenantCronState } from '@mjolnir/db/schema/platform';

import {
  findTenantRowById,
  insertMigrationRun,
  latestRunOfKind,
  listOpenImpersonations,
  listTenantsDeletedBefore,
  updateMigrationRun,
  updateTenantRow,
  type TenantRow,
} from './repository.js';
import { PURGE_AFTER_DAYS, type ProvisionPayload } from './service.js';
import { endImpersonation } from '../../lib/impersonation.js';
import { defineCron, defineJob, type JobRunInfo } from '../../lib/jobs-registry.js';
import { sendEmail } from '../../lib/mailer.js';
import { invalidateTenantRegistry } from '../../lib/tenant-registry.js';
import { panelLink } from '../../lib/urls.js';
import { findUserByEmail } from '../auth/repository.js';
import { findPendingInvitationByEmail, insertInvitation } from '../invitations/repository.js';
import { INVITATION_DAYS, invitationLinks } from '../invitations/service.js';
import { findRoleByKey } from '../roles/repository.js';

export const PROVISION_STEPS = [
  'validate',
  'create_db',
  'store_dsn',
  'migrate',
  'seed',
  'create_owner',
  'activate',
] as const;
export type ProvisionStep = (typeof PROVISION_STEPS)[number];

export const TENANT_PROVISIONED_TOPIC = 'tenant.provisioned';

function adminOptions(job: JobRunInfo): AdminOptions {
  const { config } = job.services;
  if (!config.DB_ADMIN_URL) throw new Error('DB_ADMIN_URL is not configured');
  return { adminUrl: config.DB_ADMIN_URL, ssl: config.DB_SSL, service: 'worker' };
}

function sessionsOf(job: JobRunInfo) {
  const sessions = job.services.stores.sessions;
  if (!sessions) throw new Error('session store unavailable');
  return sessions;
}

async function loadTarget(job: JobRunInfo, id: string): Promise<TenantRow | null> {
  const row = await findTenantRowById(job.services.data.system.write, id);
  if (!row || row.isSystem) {
    job.services.log.warn({ tenantId: id }, 'tenant job target missing; dropped');
    return null;
  }
  return row;
}

/** The step a retry resumes from: the one that failed last time, or the first. */
async function resumeFrom(job: JobRunInfo, tenantId: string): Promise<ProvisionStep> {
  const latest = await latestRunOfKind(job.services.data.system.write, tenantId, 'provision');
  if (latest?.status === 'failed' && latest.step) {
    const step = PROVISION_STEPS.find((candidate) => candidate === latest.step);
    if (step) return step;
  }
  return PROVISION_STEPS[0];
}

async function tenantUrl(job: JobRunInfo, row: TenantRow): Promise<string> {
  const urls = decryptDbUrls(job.services.data.keys, row);
  if (!urls) throw new Error('tenant has no database URL');
  return urls.url;
}

// --- steps -------------------------------------------------------------------------------------

async function stepValidate(job: JobRunInfo, row: TenantRow): Promise<void> {
  if (row.dbMode === 'managed' && !job.services.config.DB_ADMIN_URL) {
    throw new Error('managed tenants need DB_ADMIN_URL');
  }
  if (row.dbMode === 'external' && !row.dbUrlEnc) {
    throw new Error('external tenants need a stored DSN');
  }
}

/** Creates the database and role; `url` is only known when the role was created now. */
async function stepCreateDb(job: JobRunInfo, row: TenantRow): Promise<TenantRow> {
  if (row.dbMode !== 'managed') return row;
  const spec = {
    database: managedDatabaseName(job.services.config.TENANCY_DB_NAME_PREFIX, row.slug),
  };
  const created = await createManagedDatabase(adminOptions(job), spec);
  // A retry after `create_db` succeeded but `store_dsn` failed finds the role in place with a
  // password nobody kept: rotate it so the DSN can be stored.
  const url = created.url ?? (await resetManagedPassword(adminOptions(job), spec));
  const dbUrlEnc = encryptDbUrl(job.services.data.keys, row.id, url);
  return { ...row, dbUrlEnc };
}

async function stepStoreDsn(job: JobRunInfo, row: TenantRow): Promise<void> {
  if (row.dbMode !== 'managed') return;
  if (!row.dbUrlEnc) throw new Error('create_db produced no DSN');
  await updateTenantRow(job.services.data.system.write, row.id, { dbUrlEnc: row.dbUrlEnc });
  await invalidateTenantRegistry(job.services, row.id);
}

async function stepMigrate(job: JobRunInfo, row: TenantRow): Promise<TenantRow> {
  const { config, log } = job.services;
  const summary = await migrateTenantDatabase(
    job.services.data.system.write,
    row,
    await tenantUrl(job, row),
    { config, log, service: 'worker' },
  );
  if (summary.error) throw new Error(summary.error);
  await invalidateTenantRegistry(job.services, row.id);
  return { ...row, schemaVersion: summary.toVersion };
}

async function stepSeed(job: JobRunInfo, row: TenantRow): Promise<void> {
  const router = await job.services.data.tenants.routerFor(toTenantRecord(row));
  await router.transaction((tx) =>
    seedTenantDatabase(tx, { log: job.services.log, locale: row.defaultLocale }),
  );
}

/**
 * Invites the owner (role `owner`) rather than creating the user: the invitation acceptance sets
 * the password and activates the account. The email goes out through the platform SMTP, the
 * tenant has none yet.
 */
async function stepCreateOwner(job: JobRunInfo, row: TenantRow): Promise<void> {
  if (!row.ownerEmail) return;
  const record = toTenantRecord(row);
  const ctx = await job.contextFor(record);
  const email = row.ownerEmail;
  const now = new Date();
  if (await findUserByEmail(ctx.db.write, email)) return;
  if (await findPendingInvitationByEmail(ctx.db.write, email, now)) return;
  const role = await findRoleByKey(ctx.db.write, 'owner');
  if (!role) throw new Error('owner role missing after seed');
  const { config } = job.services;
  const { token, secret } = invitationLinks(config.SECURITY_STATE_SECRET).issue(row.id);
  await ctx.db.transaction(async (tx) => {
    const inserted = await insertInvitation(tx, {
      email,
      roleId: role.id,
      tokenHash: sha256(secret),
      invitedBy: null,
      expiresAt: new Date(now.getTime() + INVITATION_DAYS * 86_400_000),
    });
    await ctx.audit({
      action: 'invitations.create',
      entityType: 'invitation',
      entityId: inserted.id,
      after: { email, roleId: role.id, origin: 'provisioning' },
    });
  });
  await sendEmail({ mailers: job.services.mailers, config }, ctx, {
    to: email,
    template: 'invitation',
    locale: row.defaultLocale,
    force: 'platform',
    params: {
      days: INVITATION_DAYS,
      link: panelLink(config, record, '/accept-invitation', { token }),
    },
  });
}

async function stepActivate(job: JobRunInfo, row: TenantRow): Promise<void> {
  await updateTenantRow(job.services.data.system.write, row.id, {
    status: 'active',
    ownerEmail: null,
  });
  await invalidateTenantRegistry(job.services, row.id);
  await job.services.stores.bus.publish(TENANT_PROVISIONED_TOPIC, { tenantId: row.id });
}

// --- jobs --------------------------------------------------------------------------------------

export const tenantProvision = defineJob<ProvisionPayload>({
  name: 'tenant.provision',
  queue: 'tenant',
  maxAttempts: 1,
  async handler(_ctx, payload, job) {
    const systemDb = job.services.data.system.write;
    let row = await loadTarget(job, payload.targetTenantId);
    if (!row) return;
    if (row.status !== 'provisioning') {
      job.services.log.info({ tenantId: row.id, status: row.status }, 'provisioning skipped');
      return;
    }
    const first = await resumeFrom(job, row.id);
    const run = await insertMigrationRun(systemDb, {
      tenantId: row.id,
      kind: 'provision',
      step: first,
      fromVersion: row.schemaVersion,
      toVersion: REQUIRED_TENANT_SCHEMA_VERSION,
    });
    const log = job.services.log.child({ tenantId: row.id, slug: row.slug, runId: run.id });
    let current: ProvisionStep = first;
    try {
      for (const step of PROVISION_STEPS.slice(PROVISION_STEPS.indexOf(first))) {
        current = step;
        job.signal.throwIfAborted();
        await updateMigrationRun(systemDb, run.id, { step });
        log.info({ step }, 'provisioning step');
        switch (step) {
          case 'validate':
            await stepValidate(job, row);
            break;
          case 'create_db':
            row = await stepCreateDb(job, row);
            break;
          case 'store_dsn':
            await stepStoreDsn(job, row);
            break;
          case 'migrate':
            row = await stepMigrate(job, row);
            break;
          case 'seed':
            await stepSeed(job, row);
            break;
          case 'create_owner':
            await stepCreateOwner(job, row);
            break;
          case 'activate':
            await stepActivate(job, row);
            break;
        }
      }
      await updateMigrationRun(systemDb, run.id, {
        status: 'succeeded',
        step: 'activate',
        toVersion: row.schemaVersion,
        finishedAt: new Date(),
      });
      log.info('tenant provisioned');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await updateMigrationRun(systemDb, run.id, {
        status: 'failed',
        step: current,
        error: message.slice(0, 2000),
        finishedAt: new Date(),
      });
      log.error({ err, step: current }, 'provisioning failed');
      // The failure is recorded on the run; the operator retries or aborts from the panel.
    }
  },
});

export const tenantMigrate = defineJob<ProvisionPayload>({
  name: 'tenant.migrate',
  queue: 'tenant',
  maxAttempts: 1,
  async handler(_ctx, payload, job) {
    const row = await loadTarget(job, payload.targetTenantId);
    if (!row) return;
    if (row.status !== 'active' && row.status !== 'suspended') return;
    const { config, log } = job.services;
    const summary = await migrateTenantDatabase(
      job.services.data.system.write,
      row,
      await tenantUrl(job, row),
      { config, log, service: 'worker' },
    );
    await invalidateTenantRegistry(job.services, row.id);
    if (summary.error) {
      log.error({ tenantId: row.id, error: summary.error }, 'tenant migration failed');
    }
  },
});

export const tenantDeprovision = defineJob<ProvisionPayload>({
  name: 'tenant.deprovision',
  queue: 'tenant',
  maxAttempts: 3,
  async handler(_ctx, payload, job) {
    const systemDb = job.services.data.system.write;
    const row = await loadTarget(job, payload.targetTenantId);
    if (!row) return;
    if (row.status !== 'deleting') {
      job.services.log.info({ tenantId: row.id, status: row.status }, 'deprovision skipped');
      return;
    }
    const run = await insertMigrationRun(systemDb, {
      tenantId: row.id,
      kind: 'deprovision',
      step: 'drop',
      fromVersion: row.schemaVersion,
      toVersion: row.schemaVersion,
    });
    const log = job.services.log.child({ tenantId: row.id, slug: row.slug, runId: run.id });
    try {
      const sessions = sessionsOf(job);
      await endImpersonation(
        { data: job.services.data, sessions, log },
        { tenantId: row.id },
        'tenant_deleted',
      );
      await sessions.deleteByTenant(row.id);
      await invalidateTenantRegistry(job.services, row.id, { closePool: true });
      await systemDb.delete(tenantCronState).where(eq(tenantCronState.tenantId, row.id));
      if (row.dbMode === 'managed' && row.dbUrlEnc) {
        await dropManagedDatabase(adminOptions(job), {
          database: managedDatabaseName(job.services.config.TENANCY_DB_NAME_PREFIX, row.slug),
        });
      }
      // External databases are left untouched: only the registry forgets the DSN.
      await updateTenantRow(systemDb, row.id, {
        status: 'deleted',
        dbUrlEnc: null,
        dbReadonlyUrlEnc: null,
        ownerEmail: null,
      });
      await invalidateTenantRegistry(job.services, row.id, { closePool: true });
      await updateMigrationRun(systemDb, run.id, { status: 'succeeded', finishedAt: new Date() });
      log.info('tenant deprovisioned');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await updateMigrationRun(systemDb, run.id, {
        status: 'failed',
        error: message.slice(0, 2000),
        finishedAt: new Date(),
      });
      throw err;
    }
  },
});

// --- daily sweep --------------------------------------------------------------------------------

export const tenantsMaintenance = defineCron({
  key: 'tenants.maintenance',
  scope: 'platform',
  queue: 'maintenance',
  schedule: '@daily',
  configurable: true,
  tenantAdjustable: false,
  description: 'Purges tenants deleted 30 days ago and closes impersonations whose session expired',
  async handler(ctx, run) {
    const systemDb = run.services.data.system.write;
    const cutoff = new Date(run.scheduledFor.getTime() - PURGE_AFTER_DAYS * 86_400_000);
    for (const row of await listTenantsDeletedBefore(systemDb, cutoff)) {
      const payload: ProvisionPayload = { targetTenantId: row.id };
      await ctx.jobs.enqueue('tenant.deprovision', payload);
    }
    const sessions = run.services.stores.sessions;
    if (!sessions) return;
    for (const open of await listOpenImpersonations(systemDb)) {
      const session = await sessions.get(open.sessionId);
      if (session && session.absoluteExpiresAt > run.scheduledFor) continue;
      await endImpersonation(
        { data: run.services.data, sessions, log: run.services.log },
        { sessionId: open.sessionId },
        'expired',
      );
    }
  },
});

export default {
  jobs: [tenantProvision, tenantMigrate, tenantDeprovision],
  crons: [tenantsMaintenance],
};
