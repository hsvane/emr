/**
 * Runs before any test file (and, critically, before its imports) so that the schema modules in
 * `@mjolnir/db` build with the right DSL (spec §18.1: `packages/db/src/dsl/index.ts` picks its
 * dialect once, at import time, from `DB_DRIVER`). `test/support/app.ts` targets the embedded
 * Postgres server or the live MariaDB server named by `TEST_MARIADB_ADMIN_URL` depending on this
 * same variable, so it must be pinned to a real dialect before any test file's imports run —
 * respect an ambient `DB_DRIVER` (e.g. the mariadb leg of the CI matrix) and default to postgres
 * only when unset.
 */
process.env.DB_DRIVER = process.env.DB_DRIVER === 'mariadb' ? 'mariadb' : 'postgres';
