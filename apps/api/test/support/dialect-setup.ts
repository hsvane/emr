/**
 * Runs before any test file (and, critically, before its imports) so that the schema modules
 * in `@mjolnir/db` build with the Postgres DSL. Integration tests always target the embedded
 * Postgres server in `test/support/app.ts` regardless of the ambient DB_DRIVER used to invoke
 * the test command (e.g. the mariadb leg of the CI matrix, spec §18.1).
 */
process.env.DB_DRIVER = 'postgres';
