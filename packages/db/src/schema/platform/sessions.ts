import { tenants } from './tenants.js';
import { t } from '../../dsl/index.js';

/** Backing table of the `sql` `SessionStore` (spec §9.1, §12.1). */
export const sessions = t.table(
  'sessions',
  {
    id: t.id(),
    tokenHash: t.text('token_hash', { length: 64 }).notNull(),
    tenantId: t
      .uuidRef('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** Null for impersonation sessions, which act as `role_key` instead of a user. */
    userId: t.uuidRef('user_id'),
    impersonatorUserId: t.uuidRef('impersonator_user_id'),
    roleKey: t.text('role_key', { length: 64 }),
    state: t.enum('state', ['active', 'pending_mfa']).notNull(),
    mfaVerifiedAt: t.timestamp('mfa_verified_at'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    lastSeenAt: t.timestamp('last_seen_at').notNull().defaultNow(),
    idleExpiresAt: t.timestamp('idle_expires_at').notNull(),
    absoluteExpiresAt: t.timestamp('absolute_expires_at').notNull(),
    ip: t.text('ip', { length: 64 }),
    userAgent: t.text('user_agent', { length: 512 }),
    reason: t.text('reason', { length: 500 }),
  },
  (cols) => [
    t.unique('sessions_token_hash_uq').on(cols.tokenHash),
    t.index('sessions_user_idx').on(cols.tenantId, cols.userId),
    t.index('sessions_absolute_expires_idx').on(cols.absoluteExpiresAt),
  ],
);

/** Login throttling counters (spec §9.2); `subject` is `email:<sha256>` or `ip:<addr>`. */
export const authAttempts = t.table(
  'auth_attempts',
  {
    id: t.id(),
    tenantId: t.uuidRef('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    subject: t.text('subject', { length: 128 }).notNull(),
    attempts: t.integer('attempts').notNull().default(0),
    lockedUntil: t.timestamp('locked_until'),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [t.unique('auth_attempts_subject_uq').on(cols.tenantId, cols.subject)],
);

export const impersonationSessions = t.table(
  'impersonation_sessions',
  {
    id: t.id(),
    platformUserId: t.uuidRef('platform_user_id').notNull(),
    tenantId: t
      .uuidRef('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sessionId: t.uuidRef('session_id').notNull(),
    roleKey: t.text('role_key', { length: 64 }).notNull(),
    reason: t.text('reason', { length: 500 }).notNull(),
    startedAt: t.timestamp('started_at').notNull().defaultNow(),
    endedAt: t.timestamp('ended_at'),
    endReason: t.text('end_reason', { length: 64 }),
  },
  (cols) => [t.index('impersonation_sessions_tenant_idx').on(cols.tenantId, cols.startedAt)],
);
