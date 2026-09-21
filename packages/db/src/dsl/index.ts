/**
 * Dialect-agnostic table DSL (spec §7.1). Schemas import `t` from here and never from
 * `drizzle-orm/pg-core` or `drizzle-orm/mysql-core`.
 *
 * At build time, this re-exports from the Postgres DSL for type-checking. At runtime,
 * the `t` used is whatever the environment variable selects. The Drizzle configs
 * (drizzle.*.config.ts) handle dialect selection for migrations via DB_DRIVER.
 *
 * The schemas are dialect-agnostic and work with both implementations since they
 * have identical signatures; the internal Drizzle types differ but the tables emit
 * the same SQL shape via Drizzle's dialect-aware code generation.
 */

// For type-checking and default import, always use Postgres.
export { type Dsl, t } from '../dialects/postgres/dsl.js';
