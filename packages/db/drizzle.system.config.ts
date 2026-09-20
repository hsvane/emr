import { defineConfig } from 'drizzle-kit';

import { loadDbEnv } from './src/env.js';

const { config } = loadDbEnv();

export default defineConfig({
  dialect: 'postgresql',
  // The system database holds both groups; only the platform tables are generated here.
  schema: './src/schema/platform/index.ts',
  out: './migrations/postgres/system',
  dbCredentials: { url: config.DB_URL },
  strict: true,
  verbose: true,
});
