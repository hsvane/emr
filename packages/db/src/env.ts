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
  defaultConfigPath,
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

  const configFile = options.configFile === undefined ? defaultConfigPath() : options.configFile;
  if (configFile && existsSync(configFile)) {
    if (hashConfig(readFileSync(configFile)) !== configHash) throw new StaleDbEnvError(envFile);
  }

  const result = validateConfig(raw, { requireGeneratedSecrets: true, consumer: 'db' });
  if (!result.config) throw new ConfigError(result.problems);
  return { config: result.config, configHash, envFile };
}
