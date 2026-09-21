import { defineConfig } from 'drizzle-kit';

import { loadDbEnv } from './src/env.js';

const { config } = loadDbEnv();

const isMariadb = config.DB_DRIVER === 'mariadb';
const dialect = isMariadb ? 'mysql' : 'postgresql';
const outDir = isMariadb ? './migrations/mariadb/tenant' : './migrations/postgres/tenant';

export default defineConfig({
  dialect,
  schema: './src/schema/tenant/index.ts',
  out: outDir,
  dbCredentials: { url: config.DB_URL },
  strict: true,
  verbose: true,
});
