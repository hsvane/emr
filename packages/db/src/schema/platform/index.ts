/**
 * Platform schema group (spec §7.6): only in the system database. drizzle-kit reads this module
 * for `pnpm db:generate:system`.
 */
export * from './infra.js';
export * from './jobs.js';
export * from './messaging.js';
export * from './sessions.js';
export * from './tenants.js';
