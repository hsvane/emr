import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'db',
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Integration files boot an embedded Postgres and migrate fresh databases, which takes more
    // than the 5 s default on a busy machine (same budget as apps/api).
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
