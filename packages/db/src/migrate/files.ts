/**
 * Reads drizzle-kit output (spec §8.1): `migrations/<dialect>/<group>/meta/_journal.json` lists
 * the migrations in order; each `<tag>.sql` holds statements separated by
 * `--> statement-breakpoint`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DB_PACKAGE_ROOT } from '../env.js';

export type MigrationGroup = 'tenant' | 'system';
export type Dialect = 'postgres' | 'mariadb';

export interface MigrationFile {
  idx: number;
  tag: string;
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
  return journal.entries
    .slice()
    .sort((a, b) => a.idx - b.idx)
    .map((entry) => ({
      idx: entry.idx,
      tag: entry.tag,
      statements: splitStatements(readFileSync(join(dir, `${entry.tag}.sql`), 'utf8')),
    }));
}

export function splitStatements(sqlText: string): string[] {
  return sqlText
    .split(BREAKPOINT)
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}
