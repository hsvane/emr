import { t } from '../../dsl/index.js';

/** Key metadata only (spec §14.4); the material lives in `SECURITY_ENCRYPTION_KEYS`. */
export const encryptionKeys = t.table('encryption_keys', {
  kid: t.text('kid', { length: 64 }).primaryKey(),
  createdAt: t.timestamp('created_at').notNull().defaultNow(),
  retiredAt: t.timestamp('retired_at'),
  rotatedBy: t.uuidRef('rotated_by'),
});

/** `sql` `CacheStore` (spec §12.1). */
export const cacheEntries = t.table(
  'cache_entries',
  {
    key: t.text('key', { length: 255 }).primaryKey(),
    value: t.bytes('value').notNull(),
    expiresAt: t.timestamp('expires_at').notNull(),
  },
  (cols) => [t.index('cache_entries_expires_idx').on(cols.expiresAt)],
);

/** `sql` `RateLimitStore` (spec §12.1). */
export const rateLimits = t.table('rate_limits', {
  key: t.text('key', { length: 255 }).primaryKey(),
  count: t.integer('count').notNull().default(0),
  windowStart: t.timestamp('window_start').notNull(),
});

/** `sql` `LockProvider` (spec §12.1). */
export const locks = t.table('locks', {
  name: t.text('name', { length: 255 }).primaryKey(),
  owner: t.text('owner', { length: 128 }).notNull(),
  expiresAt: t.timestamp('expires_at').notNull(),
});

/** Polling `EventBus` (spec §12.1); rows are pruned by a cron. */
export const events = t.table(
  'events',
  {
    id: t.id(),
    topic: t.text('topic', { length: 120 }).notNull(),
    payload: t.json('payload').notNull(),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [t.index('events_topic_created_idx').on(cols.topic, cols.createdAt)],
);
