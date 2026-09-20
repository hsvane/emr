import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  ConfigError,
  GENERATED_HEADER,
  generateAll,
  hashConfig,
  loadConfig,
} from '@mjolnir/config';

import { StaleConfigError, loadApiConfig, trustProxyOption } from '../src/config.js';

describe('loadApiConfig', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mjolnir-api-config-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function writeEnv(configText: string): { envFile: string; configFile: string } {
    const configFile = join(dir, 'mjolnir.config');
    writeFileSync(configFile, configText);
    const { config } = loadConfig({ file: configFile });
    const files = generateAll(config, { hash: hashConfig(configText), rootDir: dir });
    const api = files.find((file) => file.path === 'apps/api/.env');
    if (!api) throw new Error('apps/api/.env not generated');
    const envFile = join(dir, 'api.env');
    writeFileSync(envFile, api.content);
    return { envFile, configFile };
  }

  it('loads the generated .env and resolves LOG_DIR against the root', () => {
    const { file } = loadConfig();
    const { envFile, configFile } = writeEnv(file.text);
    const apiConfig = loadApiConfig({ envFile, configFile, rootDir: dir });
    expect(apiConfig.config.APP_NAME).toBeTruthy();
    expect(apiConfig.configHash).toBe(hashConfig(file.text));
    expect(apiConfig.logDir).toBe(join(dir, 'logs'));
    expect(apiConfig.envFile).toBe(envFile);
  });

  it('fails when the .env is missing', () => {
    expect(() =>
      loadApiConfig({
        envFile: join(dir, 'missing.env'),
        configFile: join(dir, 'x'),
        rootDir: dir,
      }),
    ).toThrow(ConfigError);
  });

  it('detects a mjolnir.config edited after the last reconfigure', () => {
    const { file } = loadConfig();
    const { envFile, configFile } = writeEnv(file.text);
    writeFileSync(configFile, `${file.text}\nAPP_NAME=Changed\n`);
    expect(() => loadApiConfig({ envFile, configFile, rootDir: dir })).toThrow(StaleConfigError);
    expect(() => loadApiConfig({ envFile, configFile, rootDir: dir })).toThrow(
      'mjolnir.config changed after the last reconfigure; run ./script/reconfigure.sh',
    );
  });

  it('rejects an .env with invalid values', () => {
    const envFile = join(dir, 'api.env');
    writeFileSync(envFile, `${GENERATED_HEADER}\nAPP_ENV=weird\n`);
    expect(() => loadApiConfig({ envFile, configFile: join(dir, 'x'), rootDir: dir })).toThrow(
      ConfigError,
    );
  });
});

describe('trustProxyOption', () => {
  it('maps the config value to the Fastify option', () => {
    expect(trustProxyOption('true')).toBe(true);
    expect(trustProxyOption('false')).toBe(false);
    expect(trustProxyOption('')).toBe(false);
    expect(trustProxyOption('127.0.0.1, 10.0.0.0/8')).toBe('127.0.0.1, 10.0.0.0/8');
  });
});
