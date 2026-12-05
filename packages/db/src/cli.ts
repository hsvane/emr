/**
 * `pnpm db:migrate:system | db:migrate:tenants [--tenant <slug>] [--concurrency N] |
 * db:status [--tenant <slug>] | seed | settings:import-legacy [--file <mjolnir.config>]` (spec §8.2,
 * §5.3). Reads the
 * generated `packages/db/.env`; exit code 1 on any failure. This is the only place the package
 * prints to the console: the owner credentials are shown once here and nowhere else.
 */
// First: selects the dialect before any table definition loads (see driver.ts).
import './preload.js';

import { readFileSync } from 'node:fs';

import pino from 'pino';

import { REPO_ROOT, parseEncryptionKeys, parseMjolnirConfig } from '@mjolnir/config';
import { envKeyProvider } from '@mjolnir/crypto';

import { assertDbDriver } from './driver.js';
import { loadDbEnv } from './env.js';
import { migrateSystem, migrateTenants, migrationStatus } from './migrate/index.js';
import { seedDemo, seedSystem } from './seed/index.js';
import { importLegacyConfig } from './seed/legacy-config.js';

const COMMANDS = [
  'migrate:system',
  'migrate:tenants',
  'status',
  'seed',
  'seed:demo',
  'settings:import-legacy',
] as const;
type Command = (typeof COMMANDS)[number];

function isCommand(value: string | undefined): value is Command {
  return COMMANDS.includes(value as Command);
}

/** `--flag value` pairs after the command; unknown flags are an error. */
function flags(argv: string[]): { tenant?: string; concurrency?: number; file?: string } {
  const out: { tenant?: string; concurrency?: number; file?: string } = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === '--tenant' && value) out.tenant = value;
    else if (flag === '--file' && value) out.file = value;
    else if (flag === '--concurrency' && value && /^[0-9]+$/.test(value)) {
      out.concurrency = Number(value);
    } else throw new Error(`unknown or incomplete option: ${flag ?? ''} ${value ?? ''}`.trim());
  }
  return out;
}

async function main(argv: string[]): Promise<number> {
  const command = argv[0];
  if (!isCommand(command)) {
    console.error(`usage: db <${COMMANDS.join('|')}> [--tenant <slug>] [--concurrency <n>]`);
    return 2;
  }
  const { file, ...options } = flags(argv.slice(1));
  const { config } = loadDbEnv();
  assertDbDriver(config.DB_DRIVER);
  const log = pino({ level: config.DB_LOG_QUERIES ? 'debug' : 'info' });
  const keys = () => {
    const parsed = parseEncryptionKeys(config.SECURITY_ENCRYPTION_KEYS);
    if (!parsed) throw new Error('SECURITY_ENCRYPTION_KEYS is empty; run ./script/reconfigure.sh');
    return envKeyProvider(parsed, config.SECURITY_ENCRYPTION_ACTIVE_KID);
  };

  switch (command) {
    case 'migrate:system': {
      const summary = await migrateSystem({ config, log });
      console.log(
        `system database: tenant schema v${summary.tenant.version} (${summary.tenant.applied.length} applied), ` +
          `system schema v${summary.system.version} (${summary.system.applied.length} applied)`,
      );
      return 0;
    }
    case 'migrate:tenants': {
      const summaries = await migrateTenants({ config, log, keys: keys(), ...options });
      if (config.TENANCY_MODE === 'single') {
        console.log('single mode: no tenant databases to migrate');
        return 0;
      }
      for (const s of summaries) {
        console.log(
          `${s.slug}: v${s.fromVersion} -> v${s.toVersion}${s.error ? ` FAILED: ${s.error}` : ''}`,
        );
      }
      return summaries.some((s) => s.error) ? 1 : 0;
    }
    case 'status': {
      const status = await migrationStatus({ config, log });
      console.log(
        `system database: tenant schema v${status.system.tenant}/${status.required.tenant}, ` +
          `system schema v${status.system.system}/${status.required.system}`,
      );
      for (const tenant of status.tenants) {
        if (options.tenant && tenant.slug !== options.tenant) continue;
        console.log(
          `  ${tenant.slug} (${tenant.status}): v${tenant.schemaVersion}${tenant.behind ? ' BEHIND' : ''}`,
        );
      }
      return 0;
    }
    case 'settings:import-legacy': {
      const path = file ?? `${REPO_ROOT}/mjolnir.config`;
      const raw = parseMjolnirConfig(readFileSync(path, 'utf8'));
      const result = await importLegacyConfig({ config, raw, keys: keys(), log });
      for (const key of result.imported) console.log(`  imported ${key} into platform settings`);
      for (const key of result.kept) {
        console.log(`  kept the panel value of ${key} (the file value was ignored)`);
      }
      for (const item of result.invalid)
        console.error(`  ${item.envKey}: ${item.message}, skipped`);
      return 0;
    }
    case 'seed': {
      const result = await seedSystem({ config, keys: keys(), log });
      if (result.ownerCreated) {
        console.log('');
        console.log('First owner created. These credentials are shown once:');
        console.log(`  email:    ${result.ownerCreated.email}`);
        console.log(`  password: ${result.ownerCreated.password}`);
        console.log('');
      }
      return 0;
    }
    case 'seed:demo': {
      // Invented patients of product SPEC §23; never real data. Single mode: the system DB is the tenant.
      if (config.TENANCY_MODE !== 'single')
        throw new Error('seed:demo runs in single-tenant mode only');
      const created = await seedDemo({ config, keys: keys(), log });
      log.info({ created }, 'seed:demo finished');
      return 0;
    }
  }
}

/** The message and every `cause` below it: Drizzle wraps the driver error, which says why. */
function describeError(err: unknown): string {
  const lines: string[] = [];
  for (let current = err, depth = 0; current !== undefined && depth < 5; depth += 1) {
    lines.push(current instanceof Error ? current.message : String(current));
    current = current instanceof Error ? current.cause : undefined;
  }
  return lines.join('\ncaused by: ');
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(describeError(err));
    process.exit(1);
  },
);
