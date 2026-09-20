import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'api',
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Integration suites boot a server (and often an embedded Postgres) per file.
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
