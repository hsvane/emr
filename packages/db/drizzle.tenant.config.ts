import { defineConfig } from 'drizzle-kit';

import { loadDbEnv } from './src/env.js';

const { config } = loadDbEnv();

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/tenant/index.ts',
  out: './migrations/postgres/tenant',
  dbCredentials: { url: config.DB_URL },
  strict: true,
  verbose: true,
});
