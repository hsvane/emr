/**
 * Pins `process.env.DB_DRIVER` from a generated `.env` before any schema module loads.
 * `dsl/index.ts` (and the admin dispatch in `index.ts`) pick their dialect once, at import time,
 * from `DB_DRIVER`, while the config loaders never write `process.env`; without this a MariaDB
 * deployment builds its tables with the Postgres DSL (dates then reach MariaDB as ISO strings it
 * rejects). Each entry point calls it from a module imported first, before anything that imports
 * a schema. An ambient `DB_DRIVER` wins (CI matrix, drizzle-kit generation).
 */
import { existsSync, readFileSync } from 'node:fs';

import { parseMjolnirConfig } from '@mjolnir/config';

export function pinDbDriver(envFile: string): void {
  if (process.env.DB_DRIVER) return;
  // A missing file is reported by the config loader that runs next.
  if (!existsSync(envFile)) return;
  const driver = parseMjolnirConfig(readFileSync(envFile, 'utf8')).DB_DRIVER;
  if (driver) process.env.DB_DRIVER = driver;
}
