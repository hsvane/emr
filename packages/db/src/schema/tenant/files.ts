import { users } from './users.js';
import { t } from '../../dsl/index.js';

export const files = t.table(
  'files',
  {
    id: t.id(),
    storageDriver: t.text('storage_driver', { length: 32 }).notNull(),
    /** Driver-specific location; never exposed to clients. */
    storageKey: t.text('storage_key', { length: 512 }).notNull(),
    originalName: t.text('original_name', { length: 255 }).notNull(),
    mime: t.text('mime', { length: 255 }).notNull(),
    size: t.bigint('size').notNull(),
    sha256: t.text('sha256', { length: 64 }).notNull(),
    visibility: t.enum('visibility', ['private', 'public']).notNull(),
    ownerId: t.uuidRef('owner_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    /** Soft delete (spec §7.7); the blob is removed by a job. */
    deletedAt: t.timestamp('deleted_at'),
  },
  (cols) => [
    t.index('files_owner_idx').on(cols.ownerId),
    t.index('files_sha256_idx').on(cols.sha256),
  ],
);
