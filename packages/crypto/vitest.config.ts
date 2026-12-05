import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'crypto',
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Argon2id with the production parameters takes seconds by design; on a CI runner with every
    // package testing in parallel a single hash exceeds Vitest's 5 s default.
    testTimeout: 30_000,
  },
});
