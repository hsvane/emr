import { t } from '../../dsl/index.js';

export const emailLog = t.table(
  'email_log',
  {
    id: t.id(),
    to: t.text('to', { length: 320 }).notNull(),
    subject: t.text('subject', { length: 500 }).notNull(),
    template: t.text('template', { length: 120 }).notNull(),
    locale: t.text('locale', { length: 10 }).notNull(),
    status: t.enum('status', ['queued', 'sent', 'failed']).notNull(),
    providerMessageId: t.text('provider_message_id', { length: 255 }),
    error: t.text('error'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    sentAt: t.timestamp('sent_at'),
  },
  (cols) => [t.index('email_log_created_idx').on(cols.createdAt)],
);
