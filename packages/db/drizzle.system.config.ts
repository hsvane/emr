import { defineConfig } from 'drizzle-kit';

import { loadDbEnv } from './src/env.js';

const { config } = loadDbEnv();

const isMariadb = config.DB_DRIVER === 'mariadb';
const dialect = isMariadb ? 'mysql' : 'postgresql';
const outDir = isMariadb ? './migrations/mariadb/system' : './migrations/postgres/system';

export default defineConfig({
  dialect,
  // The system database holds both groups; only the platform tables are generated here.
  schema: './src/schema/platform/index.ts',
  out: outDir,
  dbCredentials: { url: config.DB_URL },
  strict: true,
  verbose: true,
});
