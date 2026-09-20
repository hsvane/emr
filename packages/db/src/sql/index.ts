/**
 * SQL helpers that shared code may use instead of raw `sql` fragments (spec §7.1). Each helper
 * has one implementation per dialect under `src/dialects/<dialect>/sql.ts`; Stage 10 adds the
 * MariaDB one (`LOWER(x) LIKE LOWER(y)`, `JSON_UNQUOTE(JSON_EXTRACT(...))`, `UTC_TIMESTAMP(3)`,
 * `ON DUPLICATE KEY UPDATE`) and this module selects it by `DB_DRIVER`.
 */
export { ilike, jsonGet, nowUtc, upsert, type UpsertClause } from '../dialects/postgres/sql.js';
