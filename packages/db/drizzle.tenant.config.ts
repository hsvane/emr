import { defineConfig } from 'drizzle-kit';

import { loadDbEnv } from './src/env.js';

// Allow overriding DB_DRIVER via environment variable for migration generation
const envDriver = process.env.DB_DRIVER;
const { config } = loadDbEnv();
const dbDriver = envDriver || config.DB_DRIVER;

const isMariadb = dbDriver === 'mariadb';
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
