/** What the migration runner needs from a dialect (spec §8.3); implemented in `dialects/<dialect>/lock.ts`. */
export interface MigrationExecutor {
  exec(sql: string, params?: readonly unknown[]): Promise<void>;
  query<T>(sql: string, params?: readonly unknown[]): Promise<T[]>;
  /** Runs `work` in one transaction where the dialect supports transactional DDL. */
  transaction<T>(work: () => Promise<T>): Promise<T>;
  /** Statements that create the `schema_migrations` bookkeeping table. */
  bootstrapSql: readonly string[];
}
