import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'api',
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Forces DB_DRIVER=postgres before @mjolnir/db schemas load, regardless of the ambient
    // driver the test command was invoked with (see test/support/dialect-setup.ts).
    setupFiles: ['./test/support/dialect-setup.ts'],
    // Integration suites boot a server (and often an embedded Postgres) per file.
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
