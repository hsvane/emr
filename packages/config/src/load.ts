/**
 * Node side of the package: reading `mjolnir.config` (or a generated `.env`) from disk, hashing
 * it and writing the generated files.
 */
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { GeneratedFile } from './generate.js';
import { parseMjolnirConfig } from './parse.js';
import type { MjolnirConfig } from './schema.js';
import {
  ConfigError,
  validateConfig,
  type ConfigProblem,
  type ValidateOptions,
} from './validate.js';

/** Absolute path of the repository root (this file lives in `packages/config/src`). */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** SHA-256 hex of the raw bytes, identical to `sha256sum mjolnir.config` (spec §5.6). */
export function hashConfig(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export interface ConfigFile {
  path: string;
  text: string;
  hash: string;
  raw: Record<string, string>;
}

/** Reads and parses a `KEY=VALUE` file. Throws `ConfigParseError` on malformed lines. */
export function readConfigFile(path: string): ConfigFile {
  const bytes = readFileSync(path);
  const text = bytes.toString('utf8');
  return { path, text, hash: hashConfig(bytes), raw: parseMjolnirConfig(text) };
}

export interface LoadOptions extends ValidateOptions {
  /** File to load. Defaults to `mjolnir.config` at the repository root, or the example file. */
  file?: string;
}

export interface LoadedConfig {
  config: MjolnirConfig;
  file: ConfigFile;
  warnings: ConfigProblem[];
}

/** Locates the configuration file: `mjolnir.config` when present, `mjolnir.config.example` otherwise. */
export function defaultConfigPath(rootDir = REPO_ROOT): string {
  const real = resolve(rootDir, 'mjolnir.config');
  return existsSync(real) ? real : resolve(rootDir, 'mjolnir.config.example');
}

/** Parse + validate + defaults (spec §5.4). Throws `ConfigError` listing every problem. */
export function loadConfig(options: LoadOptions = {}): LoadedConfig {
  const file = readConfigFile(options.file ?? defaultConfigPath());
  const result = validateConfig(file.raw, options);
  if (!result.config) throw new ConfigError(result.problems);
  return { config: result.config, file, warnings: result.warnings };
}

/** Writes the generated files under `rootDir`; files carrying secrets get mode 0600. */
export function writeGeneratedFiles(files: GeneratedFile[], rootDir = REPO_ROOT): string[] {
  const written: string[] = [];
  for (const file of files) {
    const target = resolve(rootDir, file.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.content, { encoding: 'utf8', mode: file.secret ? 0o600 : 0o644 });
    if (file.secret) chmodSync(target, 0o600);
    written.push(file.path);
  }
  return written;
}
