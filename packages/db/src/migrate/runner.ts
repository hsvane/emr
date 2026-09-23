/**
 * Applies pending migrations of one group to one database (spec §8.3). The caller holds the
 * migration lock; each migration runs in its own transaction so a failure leaves the database at
 * a known version.
 */
import type { Logger } from 'pino';

import type { MigrationExecutor } from './executor.js';
import type { MigrationFile, MigrationGroup } from './files.js';

interface AppliedRow {
  idx: number;
  tag: string;
}

export interface MigrationResult {
  group: MigrationGroup;
  applied: string[];
  /** Number of migrations applied in total, i.e. the schema version. */
  version: number;
}

export class MigrationMismatchError extends Error {
  constructor(group: MigrationGroup, idx: number, expected: string, found: string) {
    super(
      `migration ${group}#${idx} in the database is "${found}" but the repository has "${expected}"`,
    );
    this.name = 'MigrationMismatchError';
  }
}

export async function bootstrap(executor: MigrationExecutor): Promise<void> {
  for (const statement of executor.bootstrapSql) await executor.exec(statement);
}

export async function appliedMigrations(
  executor: MigrationExecutor,
  group: MigrationGroup,
): Promise<AppliedRow[]> {
  return executor.query<AppliedRow>(
    'select idx, tag from schema_migrations where group_name = $1 order by idx',
    [group],
  );
}

/**
 * The schema generation reached by the highest-idx applied migration that this build's
 * migration files still know about (spec §8.3). This is what makes the number comparable
 * across dialects: it comes from each migration's `version` (packages/db/migrations/<dialect>/
 * <group>/schema-version.json), not from how many files/rows got there.
 */
function versionFromApplied(appliedIdx: Iterable<number>, files: MigrationFile[]): number {
  const versionByIdx = new Map(files.map((file) => [file.idx, file.version]));
  let version = 0;
  for (const idx of appliedIdx) {
    const fileVersion = versionByIdx.get(idx);
    if (fileVersion !== undefined) version = Math.max(version, fileVersion);
  }
  return version;
}

/** Applied migrations of `group`, `0` when the bookkeeping table does not exist yet. */
export async function currentVersion(
  executor: MigrationExecutor,
  group: MigrationGroup,
  files: MigrationFile[],
): Promise<number> {
  try {
    const applied = await appliedMigrations(executor, group);
    return versionFromApplied(
      applied.map((row) => row.idx),
      files,
    );
  } catch {
    return 0;
  }
}

export async function applyMigrations(
  executor: MigrationExecutor,
  group: MigrationGroup,
  files: MigrationFile[],
  log: Logger,
): Promise<MigrationResult> {
  await bootstrap(executor);
  const done = await appliedMigrations(executor, group);
  const doneByIdx = new Map(done.map((row) => [row.idx, row.tag]));

  for (const [idx, tag] of doneByIdx) {
    const file = files.find((candidate) => candidate.idx === idx);
    if (!file) {
      // A newer deployment already migrated this database; the running code is older. Refuse
      // to touch it rather than guess (spec §8.4 expand/contract keeps it compatible).
      log.warn({ group, idx, tag }, 'database has a migration this build does not know');
      continue;
    }
    if (file.tag !== tag) throw new MigrationMismatchError(group, idx, file.tag, tag);
  }

  const applied: string[] = [];
  for (const file of files) {
    if (doneByIdx.has(file.idx)) continue;
    const started = Date.now();
    await executor.transaction(async () => {
      for (const statement of file.statements) await executor.exec(statement);
      await executor.exec(
        'insert into schema_migrations (group_name, idx, tag) values ($1, $2, $3)',
        [group, file.idx, file.tag],
      );
    });
    applied.push(file.tag);
    log.info({ group, tag: file.tag, durationMs: Date.now() - started }, 'migration applied');
    doneByIdx.set(file.idx, file.tag);
  }

  return { group, applied, version: versionFromApplied(doneByIdx.keys(), files) };
}
