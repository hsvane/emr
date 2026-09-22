/**
 * Tenant schema group (spec §7.5): present in every database, including the system one.
 * drizzle-kit reads this module for `pnpm db:generate:tenant`.
 */
export * from './ai.js';
export * from './api-keys.js';
export * from './audit-log.js';
export * from './channels.js';
export * from './email-log.js';
export * from './files.js';
export * from './invitations.js';
export * from './jobs.js';
export * from './mfa.js';
export * from './roles.js';
export * from './settings.js';
export * from './social.js';
export * from './translations.js';
export * from './users.js';
