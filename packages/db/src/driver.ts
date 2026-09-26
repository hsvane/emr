/**
 * `src/dsl`, `src/sql` and the admin helpers pick their dialect from `process.env.DB_DRIVER` the
 * first time they are imported (spec §7.1), but the entry points read their generated `.env`
 * inside `main()`, after every import has evaluated. Each entry point therefore imports a
 * side-effect `preload` module first, which calls `useDbDriverFrom()` with its `.env` before any
 * table definition loads; without it a MariaDB install ran Postgres table definitions against
 * mysql2 (the seed's first `datetime` insert failed). The generated file wins over the ambient
 * environment because the connection settings come from it too.
 */
import { existsSync, readFileSync } from 'node:fs';

import { parseMjolnirConfig } from '@mjolnir/config';

/** Copies `DB_DRIVER` from a generated `.env` into `process.env`; a missing file is left to the loader. */
export function useDbDriverFrom(envFile: string): void {
  if (!existsSync(envFile)) return;
  const driver = parseMjolnirConfig(readFileSync(envFile, 'utf8')).DB_DRIVER;
  if (driver) process.env.DB_DRIVER = driver;
}

/** Fails fast when the loaded table definitions belong to another dialect than the configuration. */
export function assertDbDriver(configured: string): void {
  const loaded = process.env.DB_DRIVER || 'postgres';
  if (loaded !== configured) {
    throw new Error(
      `DB_DRIVER is ${configured} but the ${loaded} table definitions are loaded; ` +
        'the entry point must import its preload module before anything from @mjolnir/db',
    );
  }
}
