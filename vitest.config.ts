import { defineConfig } from 'vitest/config';

// Root Vitest configuration: every workspace package with its own vitest.config.ts is a project
// (`pnpm vitest` at the root runs them all; `turbo run test` runs each package's `test` script).
export default defineConfig({
  test: {
    projects: ['apps/*/vitest.config.ts', 'packages/*/vitest.config.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      reportsDirectory: './coverage',
    },
  },
});
