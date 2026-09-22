/**
 * Loads the generated `packages/db/.env` (spec §5.5) for drizzle-kit and the migration CLI.
 * The API and worker load their own generated file and hand the values to `createDbClient`;
 * nothing here reads `process.env`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ConfigError,
  type MjolnirConfig,
  REPO_ROOT,
  hashConfig,
  parseMjolnirConfig,
  validateConfig,
} from '@mjolnir/config';

export const DB_PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export interface DbEnv {
  config: MjolnirConfig;
  /** Hash of the `mjolnir.config` the `.env` was generated from. */
  configHash: string;
  envFile: string;
}

export class StaleDbEnvError extends Error {
  constructor(envFile: string) {
    super(`${envFile} is older than mjolnir.config; run ./script/reconfigure.sh`);
    this.name = 'StaleDbEnvError';
  }
}

export interface LoadDbEnvOptions {
  envFile?: string;
  /** `mjolnir.config` to compare the hash against; `null` skips the staleness check. */
  configFile?: string | null;
}

export function loadDbEnv(options: LoadDbEnvOptions = {}): DbEnv {
  const envFile = options.envFile ?? resolve(DB_PACKAGE_ROOT, '.env');
  if (!existsSync(envFile)) {
    throw new Error(`${envFile} is missing; run ./script/reconfigure.sh`);
  }
  const raw = parseMjolnirConfig(readFileSync(envFile, 'utf8'));
  const configHash = raw.CONFIG_HASH ?? '';
  delete raw.CONFIG_HASH;

  // The literal `mjolnir.config`, not `defaultConfigPath()`'s fallback to `mjolnir.config.example`
  // (right for "give me something to load defaults from", wrong here): a real deployment never
  // has a `mjolnir.config` at all, only the generated `.env`, and `.example` is a committed file
  // that's always present wherever the repo source is — comparing the `.env`'s hash against it
  // fails every time (found running a migration container built from this repo, spec §8.5's
  // init-container step) instead of correctly skipping the check when there's nothing to compare
  // against, exactly like apps/api/src/config.ts already does for the same staleness check.
  const configFile =
    options.configFile === undefined ? resolve(REPO_ROOT, 'mjolnir.config') : options.configFile;
  if (configFile && existsSync(configFile)) {
    if (hashConfig(readFileSync(configFile)) !== configHash) throw new StaleDbEnvError(envFile);
  }

  const result = validateConfig(raw, { requireGeneratedSecrets: true, consumer: 'db' });
  if (!result.config) throw new ConfigError(result.problems);
  return { config: result.config, configHash, envFile };
}
