import { tasks } from './jobs.js';
import { users } from './users.js';
import { t } from '../../dsl/index.js';

/** Every AI provider call, sync or async, succeeded or failed (spec §11.7). */
export const aiInteractions = t.table(
  'ai_interactions',
  {
    id: t.id(),
    kind: t.enum('kind', ['chat', 'vision', 'stt', 'tts', 'agent', 'test']).notNull(),
    taskKey: t.text('task_key', { length: 120 }),
    taskId: t.uuidRef('task_id').references(() => tasks.id, { onDelete: 'set null' }),
    conversationId: t.uuidRef('conversation_id'),
    provider: t.text('provider', { length: 64 }).notNull(),
    model: t.text('model', { length: 120 }).notNull(),
    /** Present per `ai.store_payloads` (full, redacted or omitted entirely). */
    request: t.json('request'),
    response: t.json('response'),
    inputTokens: t.integer('input_tokens').notNull().default(0),
    outputTokens: t.integer('output_tokens').notNull().default(0),
    durationMs: t.integer('duration_ms').notNull().default(0),
    status: t.enum('status', ['succeeded', 'failed', 'timeout', 'cancelled']).notNull(),
    errorCode: t.text('error_code', { length: 64 }),
    error: t.text('error'),
    rating: t.enum('rating', ['up', 'down']),
    correction: t.text('correction'),
    /** Free-form note of the rater; unlike `correction` it never becomes a lesson. */
    comment: t.text('comment', { length: 2000 }),
    feedbackBy: t.uuidRef('feedback_by').references(() => users.id, { onDelete: 'set null' }),
    feedbackAt: t.timestamp('feedback_at'),
    requestedBy: t.uuidRef('requested_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [
    t.index('ai_interactions_kind_idx').on(cols.kind, cols.createdAt),
    t.index('ai_interactions_conversation_idx').on(cols.conversationId),
    t.index('ai_interactions_task_idx').on(cols.taskId),
    t.index('ai_interactions_requested_by_idx').on(cols.requestedBy, cols.createdAt),
  ],
);

/** Learned instructions injected into agent/task prompts (spec §11.7). */
export const aiLessons = t.table('ai_lessons', {
  id: t.id(),
  /** Null applies to every task key. */
  taskKey: t.text('task_key', { length: 120 }),
  trigger: t.enum('trigger', ['failure', 'feedback', 'manual']).notNull(),
  summary: t.text('summary', { length: 500 }).notNull(),
  instruction: t.text('instruction').notNull(),
  sourceInteractionId: t
    .uuidRef('source_interaction_id')
    .references(() => aiInteractions.id, { onDelete: 'set null' }),
  enabled: t.boolean('enabled').notNull().default(true),
  createdBy: t.uuidRef('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: t.timestamp('created_at').notNull().defaultNow(),
  updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
});
