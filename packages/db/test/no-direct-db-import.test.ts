import { resolve } from 'node:path';

import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';

import { mjolnirPlugin } from '@mjolnir/eslint-config';

const root = resolve('/repo');
const linter = new Linter({ cwd: root });
const config = [
  {
    files: ['**/*.ts'],
    plugins: { mjolnir: mjolnirPlugin },
    languageOptions: { ecmaVersion: 2023 as const, sourceType: 'module' as const },
    rules: { 'mjolnir/no-direct-db-import': 'error' as const },
  },
];

function lint(code: string, filename: string): string[] {
  return linter.verify(code, config, { filename: resolve(root, filename) }).map((m) => m.message);
}

describe('mjolnir/no-direct-db-import', () => {
  it('fails on a deliberately wrong file outside packages/db', () => {
    const messages = lint(
      [
        "import { drizzle } from 'drizzle-orm/node-postgres';",
        "import { pgTable } from 'drizzle-orm/pg-core';",
        "import pg from 'pg';",
        "import { createSystemPools } from '@mjolnir/db/client';",
      ].join('\n'),
      'apps/api/src/modules/users/repository.ts',
    );
    expect(messages).toHaveLength(4);
    expect(messages[0]).toContain('drizzle-orm/node-postgres');
    expect(messages[1]).toContain('drizzle-orm/pg-core');
  });

  it('allows the public surface of @mjolnir/db and the package itself', () => {
    expect(
      lint(
        "import { eq } from 'drizzle-orm';\nimport { users } from '@mjolnir/db/schema/tenant';\nimport { t } from '@mjolnir/db/dsl';",
        'apps/api/src/modules/users/repository.ts',
      ),
    ).toEqual([]);
    expect(
      lint(
        "import { pgTable } from 'drizzle-orm/pg-core';",
        'packages/db/src/dialects/postgres/dsl.ts',
      ),
    ).toEqual([]);
  });
});
