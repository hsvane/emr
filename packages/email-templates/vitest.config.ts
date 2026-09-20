import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'email-templates',
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
