import { users } from './users.js';
import { t } from '../../dsl/index.js';

export const mfaMethods = t.table(
  'mfa_methods',
  {
    id: t.id(),
    userId: t
      .uuidRef('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: t.enum('type', ['totp', 'email', 'whatsapp']).notNull(),
    /** TOTP secret, encrypted with AAD `mfa_methods|secret_enc|<id>` (spec §14.4). */
    secretEnc: t.text('secret_enc'),
    /** Email address or E.164 number for the `email` and `whatsapp` types. */
    destination: t.text('destination', { length: 320 }),
    verifiedAt: t.timestamp('verified_at'),
    isPrimary: t.boolean('is_primary').notNull().default(false),
    /** Last accepted TOTP time step; a code from the same or an older step is a replay (spec §9.4). */
    lastUsedStep: t.integer('last_used_step'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [t.index('mfa_methods_user_idx').on(cols.userId)],
);

export const mfaChallenges = t.table(
  'mfa_challenges',
  {
    id: t.id(),
    userId: t
      .uuidRef('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    methodId: t
      .uuidRef('method_id')
      .notNull()
      .references(() => mfaMethods.id, { onDelete: 'cascade' }),
    codeHash: t.text('code_hash', { length: 64 }).notNull(),
    purpose: t.enum('purpose', ['login', 'step_up', 'enroll']).notNull(),
    attempts: t.integer('attempts').notNull().default(0),
    expiresAt: t.timestamp('expires_at').notNull(),
    consumedAt: t.timestamp('consumed_at'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [t.index('mfa_challenges_user_idx').on(cols.userId)],
);

export const mfaRecoveryCodes = t.table(
  'mfa_recovery_codes',
  {
    id: t.id(),
    userId: t
      .uuidRef('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: t.text('code_hash', { length: 64 }).notNull(),
    usedAt: t.timestamp('used_at'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [t.index('mfa_recovery_codes_user_idx').on(cols.userId)],
);
