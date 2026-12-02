/**
 * WhatsApp through Baileys (plan/18, product SPEC §18): senders with their rate limit,
 * templates with rotating variants, campaigns from smart lists, the per-message log and the
 * inbound messages that carry the "BAJA" opt-out.
 */
import { organizations } from './emr-orgs.js';
import { patientContacts, patients } from './emr-patients.js';
import { users } from './users.js';
import { t } from '../../dsl/index.js';

const orgRef = () =>
  t
    .uuidRef('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' });

export const emrWaSenders = t.table(
  'emr_wa_senders',
  {
    id: t.id(),
    organizationId: orgRef(),
    phone: t.text('phone', { length: 40 }).notNull(),
    label: t.text('label', { length: 120 }).notNull(),
    status: t.enum('status', ['unlinked', 'linking', 'connected', 'disconnected']).notNull(),
    /** Baileys credentials, encrypted with AAD (`wa_senders`, `auth_state`, id) — rule 7. */
    authState: t.bytes('auth_state'),
    rateMessages: t.integer('rate_messages').notNull(),
    rateSeconds: t.integer('rate_seconds').notNull(),
    jitterMinS: t.integer('jitter_min_s').notNull(),
    jitterMaxS: t.integer('jitter_max_s').notNull(),
    lastSeenAt: t.timestamp('last_seen_at'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [t.unique('emr_wa_senders_phone_uq').on(cols.phone)],
);

export const emrWaTemplates = t.table(
  'emr_wa_templates',
  {
    id: t.id(),
    organizationId: orgRef(),
    name: t.text('name', { length: 120 }).notNull(),
    locale: t.text('locale', { length: 10 }).notNull(),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [t.index('emr_wa_templates_org_idx').on(cols.organizationId)],
);

export const emrWaTemplateVariants = t.table(
  'emr_wa_template_variants',
  {
    id: t.id(),
    templateId: t
      .uuidRef('template_id')
      .notNull()
      .references(() => emrWaTemplates.id, { onDelete: 'cascade' }),
    body: t.text('body').notNull(),
    sort: t.integer('sort').notNull().default(0),
  },
  (cols) => [t.index('emr_wa_template_variants_tpl_idx').on(cols.templateId, cols.sort)],
);

export const emrWaCampaigns = t.table(
  'emr_wa_campaigns',
  {
    id: t.id(),
    organizationId: orgRef(),
    senderId: t
      .uuidRef('sender_id')
      .notNull()
      .references(() => emrWaSenders.id, { onDelete: 'restrict' }),
    templateId: t
      .uuidRef('template_id')
      .notNull()
      .references(() => emrWaTemplates.id, { onDelete: 'restrict' }),
    createdBy: t.uuidRef('created_by').references(() => users.id, { onDelete: 'set null' }),
    /** The smart-list filter and the variable values (`date`, `time`, `hospital`). */
    source: t.json('source').$type<Record<string, unknown>>().notNull(),
    onlyRepliedBefore: t.boolean('only_replied_before').notNull().default(false),
    status: t.enum('status', ['queued', 'sending', 'done', 'cancelled']).notNull(),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [t.index('emr_wa_campaigns_org_idx').on(cols.organizationId, cols.createdAt)],
);

export const emrWaMessages = t.table(
  'emr_wa_messages',
  {
    id: t.id(),
    campaignId: t
      .uuidRef('campaign_id')
      .notNull()
      .references(() => emrWaCampaigns.id, { onDelete: 'cascade' }),
    patientId: t.uuidRef('patient_id').references(() => patients.id, { onDelete: 'set null' }),
    contactId: t
      .uuidRef('contact_id')
      .references(() => patientContacts.id, { onDelete: 'set null' }),
    phone: t.text('phone', { length: 40 }).notNull(),
    variantId: t.uuidRef('variant_id'),
    renderedBody: t.text('rendered_body').notNull(),
    status: t.enum('status', ['queued', 'sent', 'failed', 'skipped']).notNull(),
    skipReason: t.text('skip_reason', { length: 64 }),
    sentAt: t.timestamp('sent_at'),
    error: t.text('error', { length: 500 }),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [
    t.index('emr_wa_messages_campaign_idx').on(cols.campaignId, cols.status),
    t.index('emr_wa_messages_phone_idx').on(cols.phone),
  ],
);

export const emrWaInbound = t.table(
  'emr_wa_inbound',
  {
    id: t.id(),
    senderId: t
      .uuidRef('sender_id')
      .notNull()
      .references(() => emrWaSenders.id, { onDelete: 'cascade' }),
    phone: t.text('phone', { length: 40 }).notNull(),
    body: t.text('body').notNull(),
    receivedAt: t.timestamp('received_at').notNull(),
  },
  (cols) => [t.index('emr_wa_inbound_phone_idx').on(cols.phone, cols.receivedAt)],
);
