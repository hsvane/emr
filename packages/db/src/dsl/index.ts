/**
 * Dialect-agnostic table DSL (spec §7.1). Schemas import `t` from here and never from
 * `drizzle-orm/pg-core` or `drizzle-orm/mysql-core`.
 *
 * This file dispatches to the correct DSL implementation based on the DB_DRIVER environment
 * variable. Both implementations export the same interface (t with table, id, json, enum, etc.)
 * but use different Drizzle cores (pg-core vs mysql-core) so that drizzle-kit emits the correct
 * dialect-specific SQL when generating migrations.
 */

import { t as mysqlT } from '../dialects/mariadb/dsl.js';
import { t as pgT, type Dsl } from '../dialects/postgres/dsl.js';

const driver = process.env.DB_DRIVER || 'postgres';

// Export the DSL implementation matching the configured driver (both dialects implement Dsl interface)
export const t: Dsl = driver === 'mariadb' ? (mysqlT as unknown as Dsl) : pgT;

export type { Dsl, ReferencedColumn } from '../dialects/postgres/dsl.js';
