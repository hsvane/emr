import { t } from '../../dsl/index.js';

/**
 * Append-only audit trail (spec §11.3). Rows are inserted inside the mutation transaction and
 * never updated or deleted by application code; retention is handled by a Stage 5 cron.
 */
export const auditLog = t.table(
  'audit_log',
  {
    id: t.id(),
    actorType: t.enum('actor_type', ['user', 'api_key', 'impersonation', 'system']).notNull(),
    /** Not a foreign key: the actor may be a platform user of another database, or deleted. */
    actorId: t.uuidRef('actor_id'),
    impersonatorId: t.uuidRef('impersonator_id'),
    action: t.text('action', { length: 120 }).notNull(),
    entityType: t.text('entity_type', { length: 64 }).notNull(),
    entityId: t.text('entity_id', { length: 128 }),
    before: t.json('before'),
    after: t.json('after'),
    ip: t.text('ip', { length: 64 }),
    userAgent: t.text('user_agent', { length: 512 }),
    requestId: t.text('request_id', { length: 64 }),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [
    t.index('audit_log_created_idx').on(cols.createdAt),
    t.index('audit_log_actor_idx').on(cols.actorId, cols.createdAt),
    t.index('audit_log_entity_idx').on(cols.entityType, cols.entityId, cols.createdAt),
  ],
);
