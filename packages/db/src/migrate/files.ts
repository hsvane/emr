/**
 * Reads drizzle-kit output (spec §8.1): `migrations/<dialect>/<group>/meta/_journal.json` lists
 * the migrations in order; each `<tag>.sql` holds statements separated by
 * `--> statement-breakpoint`.
 *
 * `schema-version.json` (hand-maintained, next to the journal) maps each tag to the schema
 * generation it reaches. It is what makes `db:status` comparable across dialects (spec §8.3):
 * dialects consolidate migrations differently (MariaDB folds several Postgres-only steps into
 * one file), so file/journal-entry count is not a valid version signal, but the generation a
 * given tag reaches is the same number in every dialect that has reached that generation.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DB_PACKAGE_ROOT } from '../env.js';

export type MigrationGroup = 'tenant' | 'system';
export type Dialect = 'postgres' | 'mariadb';

export interface MigrationFile {
  idx: number;
  tag: string;
  version: number;
  statements: string[];
}

interface Journal {
  entries: { idx: number; tag: string }[];
}

const BREAKPOINT = '--> statement-breakpoint';

export function migrationsDir(dialect: Dialect, group: MigrationGroup, root = DB_PACKAGE_ROOT) {
  return join(root, 'migrations', dialect, group);
}

export function loadMigrations(dir: string): MigrationFile[] {
  const journal = JSON.parse(readFileSync(join(dir, 'meta', '_journal.json'), 'utf8')) as Journal;
  const schemaVersions = JSON.parse(
    readFileSync(join(dir, 'schema-version.json'), 'utf8'),
  ) as Record<string, number>;
  return journal.entries
    .slice()
    .sort((a, b) => a.idx - b.idx)
    .map((entry) => {
      const version = schemaVersions[entry.tag];
      if (version === undefined) {
        throw new Error(`${dir}: schema-version.json is missing an entry for "${entry.tag}"`);
      }
      return {
        idx: entry.idx,
        tag: entry.tag,
        version,
        statements: splitStatements(readFileSync(join(dir, `${entry.tag}.sql`), 'utf8')),
      };
    });
}

export function splitStatements(sqlText: string): string[] {
  return sqlText
    .split(BREAKPOINT)
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}
