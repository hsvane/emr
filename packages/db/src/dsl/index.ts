/**
 * Dialect-agnostic table DSL (spec §7.1). Schemas import `t` from here and never from
 * `drizzle-orm/pg-core` or `drizzle-orm/mysql-core`.
 *
 * Only Postgres exists today. Stage 10 turns this module into a `DB_DRIVER` switch that returns
 * the `mysql-core` implementation from `dialects/mariadb/dsl.ts`; every builder keeps the same
 * signature so the schema files do not change.
 */
export { t, type Dsl } from '../dialects/postgres/dsl.js';
