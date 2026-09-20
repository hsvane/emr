/**
 * Project rule `mjolnir/no-direct-db-import`.
 *
 * From Stage 2 on, tenant data is only reachable through `ctx.db` (spec 6.4, CLAUDE.md rule 2).
 * This rule flags imports of database client constructors and of the internal client modules of
 * `@mjolnir/db` outside `packages/db` itself. The dialect column builders are listed too: tables
 * are declared with the dialect-agnostic DSL (`@mjolnir/db/dsl`, spec 7.1), never with
 * `drizzle-orm/pg-core` directly.
 */

/** Import sources that create a database client. Nothing outside `packages/db` may use them. */
const FORBIDDEN_SOURCES = [
  'drizzle-orm/node-postgres',
  'drizzle-orm/mysql2',
  'pg',
  'mysql2',
  'mysql2/promise',
  'drizzle-orm/pg-core',
  'drizzle-orm/mysql-core',
  '@mjolnir/db/client',
];

/** @type {import('eslint').Rule.RuleModule} */
export const noDirectDbImport = {
  meta: {
    type: 'problem',
    docs: {
      description: 'disallow creating database clients outside packages/db; use ctx.db (spec 6.4)',
    },
    schema: [],
    messages: {
      forbidden:
        '{{source}} must not be imported here. Tenant data is reached through ctx.db (spec 6.4).',
    },
  },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');
    if (filename.includes('/packages/db/')) return {};
    return {
      ImportDeclaration(node) {
        const source = String(node.source.value);
        if (FORBIDDEN_SOURCES.includes(source)) {
          context.report({ node, messageId: 'forbidden', data: { source } });
        }
      },
    };
  },
};
