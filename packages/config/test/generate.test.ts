import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  GENERATED_HEADER,
  PANEL_MAPPING,
  composeProfiles,
  generateAll,
  generatePanelEnv,
  parseDsn,
} from '../src/generate.js';
import { hashConfig, writeGeneratedFiles } from '../src/load.js';
import { parseMjolnirConfig } from '../src/parse.js';
import { isSecretKey, keysFor } from '../src/schema.js';
import { validateConfig } from '../src/validate.js';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const example = parseMjolnirConfig(readFileSync(resolve(ROOT, 'mjolnir.config.example'), 'utf8'));
const HASH = hashConfig('APP_NAME=Mjolnir\n');
const KEY = 'k1:' + Buffer.alloc(32, 7).toString('base64');

function config(overrides: Record<string, string> = {}) {
  const result = validateConfig(
    {
      ...example,
      SECURITY_ENCRYPTION_KEYS: KEY,
      SECURITY_STATE_SECRET: Buffer.alloc(32, 9).toString('base64'),
      META_WEBHOOK_VERIFY_TOKEN: 'verify',
      DB_URL: 'postgres://mjolnir:p%40ss%20word@127.0.0.1:5432/mjolnir',
      ...overrides,
    },
    { requireGeneratedSecrets: true },
  );
  if (!result.config)
    throw new Error(result.problems.map((p) => `${p.key}: ${p.message}`).join('\n'));
  return result.config;
}

const OPTIONS = { hash: HASH, rootDir: '/srv/mjolnir' };

describe('generateAll', () => {
  it('produces the six files of spec 5.5 with the GENERATED header', () => {
    const files = generateAll(config(), OPTIONS);
    expect(files.map((file) => file.path)).toEqual([
      'apps/api/.env',
      'apps/adminpanel/.env',
      'infra/.env',
      'packages/db/.env',
      'infra/observability/prometheus/prometheus.yml',
      '.run/config.hash',
    ]);
    for (const file of files.filter((f) => f.path.endsWith('.env') || f.path.endsWith('.yml'))) {
      expect(
        file.content.startsWith(`${GENERATED_HEADER}\n# source hash: ${HASH}\n`),
        file.path,
      ).toBe(true);
    }
    expect(files[5]?.content).toBe(`${HASH}\n`);
  });

  it('matches the snapshot for the defaults', () => {
    const files = generateAll(config(), OPTIONS);
    expect(Object.fromEntries(files.map((file) => [file.path, file.content]))).toMatchSnapshot();
  });

  it('every generated .env round-trips through the parser', () => {
    const files = generateAll(
      config({ REDIS_KEY_PREFIX: "Hans' Panel", LOG_DIR: 'Team # 1' }),
      OPTIONS,
    );
    const api = parseMjolnirConfig(files[0]!.content);
    expect(api['REDIS_KEY_PREFIX']).toBe("Hans' Panel");
    expect(api['LOG_DIR']).toBe('Team # 1');
    expect(api['CONFIG_HASH']).toBe(HASH);
    expect(api['API_PORT']).toBe('3000');
    expect(api['SECURITY_ENCRYPTION_KEYS']).toBe(KEY);
    expect(api['SERVICES_PANEL_PORT']).toBeUndefined();
    expect(api['SERVICES_MAILPIT_UI_PORT']).toBeUndefined();
  });

  it('never writes a secret into the panel file', () => {
    const files = generateAll(config(), OPTIONS);
    const panel = parseMjolnirConfig(files[1]!.content);
    expect(Object.keys(panel)).toEqual(Object.keys(PANEL_MAPPING));
    expect(Object.keys(panel).every((key) => key.startsWith('VITE_'))).toBe(true);
    expect(panel['VITE_DEV_API_PROXY_TARGET']).toBe('http://127.0.0.1:3000');
    expect(panel['VITE_DEV_PORT']).toBe('5173');
    expect(files[1]!.content).not.toContain(KEY);
    expect(
      Object.values(PANEL_MAPPING).some(
        (source) => typeof source === 'string' && isSecretKey(source),
      ),
    ).toBe(false);
  });

  it('refuses a panel mapping that names a secret key', () => {
    expect(() =>
      generatePanelEnv(config(), {
        ...OPTIONS,
        panelMapping: { ...PANEL_MAPPING, VITE_DB_URL: 'DB_URL' },
      }),
    ).toThrow(/refusing to map secret key DB_URL to VITE_DB_URL/);
  });

  it('derives the compose profiles and DB credentials for infra/.env', () => {
    const files = generateAll(
      config({ SERVICES_MINIO_ENABLED: 'true', SERVICES_REDIS_ENABLED: 'true' }),
      OPTIONS,
    );
    const infra = parseMjolnirConfig(files[2]!.content);
    expect(infra['COMPOSE_PROFILES']).toBe('postgres,mailpit,minio,redis');
    expect(infra['COMPOSE_PROJECT_NAME']).toBe('mjolnir');
    expect(infra['DB_DRIVER']).toBe('postgres');
    expect(infra['DB_USER']).toBe('mjolnir');
    expect(infra['DB_PASSWORD']).toBe('p@ss word');
    expect(infra['DB_NAME']).toBe('mjolnir');
    expect(infra['SERVICES_DATA_DIR_ABS']).toBe('/srv/mjolnir/data');
    expect(infra['LOG_DIR_ABS']).toBe('/srv/mjolnir/logs');
    expect(infra['SERVICES_DB_PORT']).toBe('5432');
    expect(infra['MINIO_ROOT_USER']).toBe('minioadmin');
  });

  it('keeps an absolute SERVICES_DATA_DIR and handles Windows roots', () => {
    const unix = generateAll(config({ SERVICES_DATA_DIR: '/var/lib/mjolnir' }), OPTIONS);
    expect(parseMjolnirConfig(unix[2]!.content)['SERVICES_DATA_DIR_ABS']).toBe('/var/lib/mjolnir');
    const windows = generateAll(config(), { ...OPTIONS, rootDir: 'Z:\\mjolnir.js' });
    expect(parseMjolnirConfig(windows[2]!.content)['SERVICES_DATA_DIR_ABS']).toBe(
      'Z:/mjolnir.js/data',
    );
  });

  it('writes packages/db/.env with every db-consumer key and the config hash', () => {
    const files = generateAll(config({ DB_SSL: 'true' }), OPTIONS);
    const parsed = parseMjolnirConfig(files[3]!.content);
    expect(Object.keys(parsed)).toEqual([...keysFor('db'), 'CONFIG_HASH']);
    expect(parsed).toMatchObject({
      DB_DRIVER: 'postgres',
      DB_URL: 'postgres://mjolnir:p%40ss%20word@127.0.0.1:5432/mjolnir',
      DB_SSL: 'true',
      TENANCY_MODE: 'single',
      SECURITY_ENCRYPTION_ACTIVE_KID: 'k1',
      CONFIG_HASH: OPTIONS.hash,
    });
    expect(parsed).not.toHaveProperty('DB_ADMIN_URL');
    expect(files[3]!.secret).toBe(true);
  });
});

describe('composeProfiles', () => {
  it('uses the driver name as the database profile', () => {
    expect(
      composeProfiles(config({ DB_DRIVER: 'mariadb', DB_URL: 'mysql://u:p@h:3306/db' })),
    ).toEqual(['mariadb', 'mailpit']);
    expect(
      composeProfiles(config({ SERVICES_DB_MANAGED: 'false', SERVICES_MAILPIT_ENABLED: 'false' })),
    ).toEqual([]);
  });
});

describe('parseDsn', () => {
  it('decodes credentials and the database name', () => {
    expect(parseDsn('mysql://u%3Ax:p%40ss@db.internal:3306/my_db')).toEqual({
      user: 'u:x',
      password: 'p@ss',
      host: 'db.internal',
      port: '3306',
      database: 'my_db',
    });
  });
});

describe('writeGeneratedFiles', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('creates directories and restricts files carrying secrets', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mjolnir-config-'));
    dirs.push(dir);
    const written = writeGeneratedFiles(generateAll(config(), { ...OPTIONS, rootDir: dir }), dir);
    expect(written).toHaveLength(6);
    expect(readFileSync(join(dir, '.run/config.hash'), 'utf8')).toBe(`${HASH}\n`);
    if (process.platform !== 'win32') {
      expect(statSync(join(dir, 'apps/api/.env')).mode & 0o777).toBe(0o600);
      expect(statSync(join(dir, 'apps/adminpanel/.env')).mode & 0o777).toBe(0o644);
    }
  });
});
