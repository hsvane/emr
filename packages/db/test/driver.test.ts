import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { assertDbDriver, useDbDriverFrom } from '../src/driver.js';

const repoRoot = resolve(import.meta.dirname, '../../..');

/** Processes that load a generated `.env` and then open the database. */
const ENTRY_POINTS = ['packages/db/src/cli.ts', 'apps/api/src/main.ts', 'apps/api/src/worker.ts'];

describe('dialect selection before the table definitions load (spec §7.1)', () => {
  let dir: string;
  let ambient: string | undefined;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mjolnir-driver-'));
    ambient = process.env.DB_DRIVER;
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    if (ambient === undefined) delete process.env.DB_DRIVER;
    else process.env.DB_DRIVER = ambient;
  });

  it('takes DB_DRIVER from the generated .env over the ambient environment', () => {
    const envFile = join(dir, '.env');
    writeFileSync(
      envFile,
      '# GENERATED\nDB_DRIVER=mariadb\nDB_URL=mysql://u:p@localhost:3306/db\n',
    );
    process.env.DB_DRIVER = 'postgres';
    useDbDriverFrom(envFile);
    expect(process.env.DB_DRIVER).toBe('mariadb');
  });

  it('leaves the environment alone when the file is missing', () => {
    process.env.DB_DRIVER = 'postgres';
    useDbDriverFrom(join(dir, 'missing.env'));
    expect(process.env.DB_DRIVER).toBe('postgres');
  });

  it('rejects a configuration whose dialect differs from the loaded one', () => {
    process.env.DB_DRIVER = 'postgres';
    expect(() => assertDbDriver('mariadb')).toThrow(/postgres table definitions are loaded/);
    expect(() => assertDbDriver('postgres')).not.toThrow();
  });

  it.each(ENTRY_POINTS)('%s imports its preload before anything else', (file) => {
    const source = readFileSync(join(repoRoot, file), 'utf8');
    const firstImport = /^import\s[^;]*;/m.exec(source)?.[0];
    expect(firstImport).toBe("import './preload.js';");
  });
});
