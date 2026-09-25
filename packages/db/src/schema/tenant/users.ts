// `files` references `users` too; both sides resolve their reference lazily, so the cycle is safe.
import { files } from './files.js';
import { t, type ReferencedColumn } from '../../dsl/index.js';

export const users = t.table(
  'users',
  {
    id: t.id(),
    /** Stored lowercase; the repository normalizes before insert and lookup. */
    email: t.text('email', { length: 320 }).notNull(),
    emailVerifiedAt: t.timestamp('email_verified_at'),
    /** Argon2id (spec §14.3); null while the user is `invited`. */
    passwordHash: t.text('password_hash'),
    name: t.text('name', { length: 200 }).notNull(),
    locale: t.text('locale', { length: 10 }),
    timezone: t.text('timezone', { length: 64 }),
    status: t.enum('status', ['active', 'invited', 'disabled']).notNull(),
    lastLoginAt: t.timestamp('last_login_at'),
    /** Profile picture (spec §11.1): a private `files` row, served through a signed URL. */
    avatarFileId: t
      .uuidRef('avatar_file_id')
      .references((): ReferencedColumn => files.id, { onDelete: 'set null' }),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [t.unique('users_email_uq').on(cols.email)],
);
