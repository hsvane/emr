import { users } from './users.js';
import { t } from '../../dsl/index.js';

export const apiKeys = t.table(
  'api_keys',
  {
    id: t.id(),
    name: t.text('name', { length: 120 }).notNull(),
    /** First characters of the key, shown in the panel to identify it. */
    prefix: t.text('prefix', { length: 16 }).notNull(),
    /** SHA-256 of the full key (spec §9.5). */
    keyHash: t.text('key_hash', { length: 64 }).notNull(),
    scopes: t.json('scopes').$type<string[]>().notNull(),
    createdBy: t.uuidRef('created_by').references(() => users.id, { onDelete: 'set null' }),
    lastUsedAt: t.timestamp('last_used_at'),
    expiresAt: t.timestamp('expires_at'),
    revokedAt: t.timestamp('revoked_at'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [t.unique('api_keys_key_hash_uq').on(cols.keyHash)],
);
