import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { scanForbiddenFeatures, scanText } from '../src/lint/forbidden-features.js';

const repoRoot = resolve(import.meta.dirname, '../../..');

/** Dialect implementations and generated SQL are the only places Postgres features belong. */
const ALLOW = [
  'packages/db/src/dialects/',
  'packages/db/src/lint/',
  'packages/db/migrations/',
  'packages/db/drizzle.',
  // The deliberately wrong fixture above.
  'packages/db/test/forbidden-features.test.ts',
];

describe('forbidden Postgres-only features (spec §7.1)', () => {
  it('flags a deliberately wrong file', () => {
    const wrong = `
      const a = sql\`select data->>'name' from files\`;
      const b = sql\`update users set name = 'x' where id = 1 returning id\`;
      const c = sql\`select * from users where email ilike '%a%'\`;
      const d = sql\`select pg_advisory_lock(1)\`;
      await client.query("LISTEN 'events'");
      const e = sql\`select * from t where id = any(array[1,2])\`;
    `;
    expect(scanText(wrong).map((hit) => hit.token)).toEqual([
      'jsonb operator',
      'RETURNING on update/delete',
      'ILIKE',
      'LISTEN/NOTIFY',
      'advisory lock',
      'array type or operator',
    ]);
  });

  it('ignores mentions in comments and plain identifiers', () => {
    const fine = `
      // never use ILIKE here; jsonb operators like ->> are dialect code
      /* returning rows after update is done with a select */
      const returning = 'ok';
      const listener = emitter.on('notification-settings', fn);
      await db.update(users).set({ name }).where(eq(users.id, id));
    `;
    expect(scanText(fine)).toEqual([]);
  });

  it('passes on the repository', () => {
    const hits = scanForbiddenFeatures({
      roots: [resolve(repoRoot, 'apps'), resolve(repoRoot, 'packages')],
      allow: ALLOW,
      base: repoRoot,
    });
    expect(hits).toEqual([]);
  });
});
