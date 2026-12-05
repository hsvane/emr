import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'i18n',
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // The first lazy catalog import is transformed cold; under the parallel `turbo run test` load
    // of a CI runner it exceeds Vitest's 5 s default.
    testTimeout: 30_000,
  },
});
