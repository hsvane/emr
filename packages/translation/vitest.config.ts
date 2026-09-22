import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'translation',
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
