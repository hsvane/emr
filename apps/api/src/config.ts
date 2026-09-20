/**
 * Boot-time configuration of the API and worker processes.
 *
 * The processes read the generated `apps/api/.env` (spec §5.5), never `mjolnir.config` directly;
 * the only use of `mjolnir.config` here is the staleness check of §5.6.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ConfigError,
  hashConfig,
  parseMjolnirConfig,
  validateConfig,
  type MjolnirConfig,
} from '@mjolnir/config';

/**
 * `apps/api`. Both `src/config.ts` and the bundled `dist/main.js` sit one level below it, which
 * is the only assumption this path makes.
 */
export const API_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_ROOT = resolve(API_ROOT, '..', '..');

/** Keys the generator adds to `apps/api/.env` on top of the catalog (spec §5.5). */
const GENERATED_ONLY_KEYS = ['API_HOST', 'API_PORT', 'CONFIG_HASH'] as const;

export interface ApiConfig {
  config: MjolnirConfig;
  /** SHA-256 of the `mjolnir.config` the `.env` was generated from (spec §5.6). */
  configHash: string;
  /** Absolute log directory (`LOG_DIR` resolved against the repository root). */
  logDir: string;
  /** Path of the file the configuration was read from; `null` when built in memory. */
  envFile: string | null;
}

export class StaleConfigError extends Error {
  override readonly name = 'StaleConfigError';
}

export interface LoadApiConfigOptions {
  /** Defaults to `apps/api/.env`. */
  envFile?: string;
  /** `mjolnir.config` used for the staleness check. Defaults to the repository root file. */
  configFile?: string;
  /** Repository root the relative `LOG_DIR` is resolved against. */
  rootDir?: string;
}

/** Builds an `ApiConfig` from an already validated configuration (tests, OpenAPI emit). */
export function buildApiConfig(
  config: MjolnirConfig,
  options: { configHash?: string; logDir?: string; rootDir?: string } = {},
): ApiConfig {
  const rootDir = options.rootDir ?? REPO_ROOT;
  return {
    config,
    configHash: options.configHash ?? '',
    logDir: options.logDir ?? resolve(rootDir, config.LOG_DIR),
    envFile: null,
  };
}

/**
 * Reads, validates and freshness-checks the generated `.env`. Throws `ConfigError` on invalid
 * values and `StaleConfigError` when `mjolnir.config` changed after the last reconfigure.
 */
export function loadApiConfig(options: LoadApiConfigOptions = {}): ApiConfig {
  const rootDir = options.rootDir ?? REPO_ROOT;
  const envFile = options.envFile ?? resolve(API_ROOT, '.env');
  if (!existsSync(envFile)) {
    throw new ConfigError([
      { key: 'apps/api/.env', message: 'not found; run ./script/reconfigure.sh' },
    ]);
  }
  const raw = parseMjolnirConfig(readFileSync(envFile, 'utf8'));
  const configHash = raw.CONFIG_HASH ?? '';
  for (const key of GENERATED_ONLY_KEYS) delete raw[key];

  const result = validateConfig(raw, { requireGeneratedSecrets: true });
  if (!result.config) {
    throw new ConfigError(
      result.problems.map((problem) => ({ ...problem, key: `${envFile}: ${problem.key}` })),
    );
  }

  const configFile = options.configFile ?? resolve(rootDir, 'mjolnir.config');
  if (existsSync(configFile) && hashConfig(readFileSync(configFile)) !== configHash) {
    throw new StaleConfigError(
      'mjolnir.config changed after the last reconfigure; run ./script/reconfigure.sh',
    );
  }

  return {
    config: result.config,
    configHash,
    logDir: resolve(rootDir, result.config.LOG_DIR),
    envFile,
  };
}

/** Fastify `trustProxy` value from `SECURITY_TRUST_PROXY` (`'true'`, `'false'` or a CIDR list). */
export function trustProxyOption(value: string): boolean | string {
  if (value === 'true') return true;
  if (value === 'false' || value === '') return false;
  return value;
}
