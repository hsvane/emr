import { roles } from './roles.js';
import { users } from './users.js';
import { t } from '../../dsl/index.js';

export const invitations = t.table(
  'invitations',
  {
    id: t.id(),
    email: t.text('email', { length: 320 }).notNull(),
    roleId: t
      .uuidRef('role_id')
      .notNull()
      .references(() => roles.id),
    /** SHA-256 of the one-time token; the plaintext only travels in the email. */
    tokenHash: t.text('token_hash', { length: 64 }).notNull(),
    invitedBy: t.uuidRef('invited_by').references(() => users.id, { onDelete: 'set null' }),
    expiresAt: t.timestamp('expires_at').notNull(),
    acceptedAt: t.timestamp('accepted_at'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [
    t.unique('invitations_token_hash_uq').on(cols.tokenHash),
    t.index('invitations_email_idx').on(cols.email),
  ],
);

export const passwordResets = t.table(
  'password_resets',
  {
    id: t.id(),
    userId: t
      .uuidRef('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: t.text('token_hash', { length: 64 }).notNull(),
    expiresAt: t.timestamp('expires_at').notNull(),
    usedAt: t.timestamp('used_at'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [
    t.unique('password_resets_token_hash_uq').on(cols.tokenHash),
    t.index('password_resets_user_idx').on(cols.userId),
  ],
);
