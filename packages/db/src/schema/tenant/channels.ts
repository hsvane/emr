/**
 * Messaging channel tables (spec §7.5, §13.3–§13.6)
 *
 * - `channels`: connected WhatsApp, Facebook Page, Instagram account
 * - `contacts`: cross-channel contact groups
 * - `contact_identities`: provider-specific contact IDs (phone, PSID, IGSID)
 * - `conversations`: one contact on one channel with a 24h window
 * - `messages`: inbound and outbound messages with delivery status
 * - `message_attachments`: files attached to messages (images, videos, documents)
 * - `wa_templates`: WhatsApp templates synced from the WABA
 */

import { users } from './users.js';
import { t } from '../../dsl/index.js';
import { translatable } from '../../translatable.js';

/**
 * A connected external account (WhatsApp phone number, Facebook Page, Instagram account).
 * `access_token_enc` is encrypted with AAD `channels|access_token_enc|<id>` (spec §14.4).
 */
export const channels = t.table(
  'channels',
  {
    id: t.id(),
    /** Type of channel: 'whatsapp', 'facebook', 'instagram'. */
    type: t.enum('type', ['whatsapp', 'facebook', 'instagram']).notNull(),
    /** External platform ID: phone number ID, page ID, IG account ID. */
    externalId: t.text('external_id', { length: 256 }).notNull(),
    /** WABA ID, business account ID, or same as externalId. */
    externalPlatformId: t.text('external_platform_id', { length: 256 }).notNull(),
    /** Display name of the channel. */
    name: t.text('name', { length: 256 }).notNull(),
    /** Picture URL from the provider. */
    picture: t.text('picture', { length: 2048 }),
    /** Long-lived access token, encrypted with AAD `channels|access_token_enc|<id>`. */
    accessTokenEnc: t.text('access_token_enc').notNull(),
    /** Channel status: 'active', 'needs_reauth', 'disabled'. */
    status: t.enum('status', ['active', 'needs_reauth', 'disabled']).notNull().default('active'),
    /** When true, this channel is used as the MFA sender for OTP messages (WhatsApp only). */
    mfaSender: t.boolean('mfa_sender').notNull().default(false),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [
    t.index('channels_type_external_idx').on(cols.type, cols.externalId),
    t.index('channels_mfa_sender_idx').on(cols.mfaSender),
  ],
);

/**
 * A contact (person or business account) across one or more channels.
 * Contacts can be merged manually (audited).
 */
export const contacts = t.table(
  'contacts',
  {
    id: t.id(),
    /** Display name from the contact or most recent message. */
    name: t.text('name', { length: 256 }),
    /** Picture URL from the provider or profile. */
    picture: t.text('picture', { length: 2048 }),
    /** Source locale detected from inbound messages; used by the translation system. */
    sourceLocale: t.text('source_locale', { length: 5 }).default('en'),
    /** Timezone of the contact (if detected). */
    timezone: t.text('timezone', { length: 40 }),
    /** Notes about the contact, with their source locale (`notes_locale`, spec §15.4). */
    ...translatable('notes', 'notes'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [t.index('contacts_created_idx').on(cols.createdAt)],
);

/**
 * A provider-specific contact identifier (phone number, PSID, IGSID).
 * Links to a contact; one contact can have multiple identities.
 */
export const contactIdentities = t.table(
  'contact_identities',
  {
    id: t.id(),
    contactId: t
      .uuidRef('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    channelId: t
      .uuidRef('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    /** Provider's contact ID: phone (E.164), PSID, IGSID, etc. */
    externalContactId: t.text('external_contact_id', { length: 256 }).notNull(),
    /** Provider's platform ID (for webhook routing). */
    externalPlatformId: t.text('external_platform_id', { length: 256 }).notNull(),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [
    t.unique('contact_identities_channel_external_uq').on(cols.channelId, cols.externalContactId),
    t.index('contact_identities_contact_idx').on(cols.contactId),
  ],
);

/**
 * A conversation: one contact on one channel.
 * `window_expires_at` tracks the 24h (or 72h for some providers) marketing window.
 * Outside the window, WhatsApp requires a template; Messenger/IG require a message tag.
 */
export const conversations = t.table(
  'conversations',
  {
    id: t.id(),
    contactId: t
      .uuidRef('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    channelId: t
      .uuidRef('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    /** Status: 'open', 'closed'. */
    status: t.enum('status', ['open', 'closed']).notNull().default('open'),
    /** User assigned to this conversation. */
    assignedToId: t.uuidRef('assigned_to_id').references(() => users.id, { onDelete: 'set null' }),
    /** Last message timestamp; used for sorting and window tracking. */
    lastMessageAt: t.timestamp('last_message_at'),
    /** Customer service window expires at this time (usually last_message_at + 24h). */
    windowExpiresAt: t.timestamp('window_expires_at'),
    /** Unread message count. */
    unreadCount: t.integer('unread_count').notNull().default(0),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [
    t.unique('conversations_contact_channel_uq').on(cols.contactId, cols.channelId),
    t.index('conversations_status_idx').on(cols.status),
    t.index('conversations_assigned_to_idx').on(cols.assignedToId),
    t.index('conversations_last_message_idx').on(cols.lastMessageAt),
  ],
);

/**
 * A message (inbound or outbound) in a conversation.
 * `payload` holds normalized provider data; `external_id` tracks the remote message ID.
 */
export const messages = t.table(
  'messages',
  {
    id: t.id(),
    conversationId: t
      .uuidRef('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    /** Direction: 'inbound' or 'outbound'. */
    direction: t.enum('direction', ['inbound', 'outbound']).notNull(),
    /** Message type: 'text', 'image', 'video', 'audio', 'document', 'sticker', 'location', 'template', 'interactive', 'reaction', 'unsupported'. */
    type: t
      .enum('type', [
        'text',
        'image',
        'video',
        'audio',
        'document',
        'sticker',
        'location',
        'template',
        'interactive',
        'reaction',
        'unsupported',
      ])
      .notNull(),
    /** Message text (for text messages), with its source locale (`body_locale`, spec §15.4). */
    ...translatable('body', 'body'),
    /** Normalized provider payload (type-specific data). */
    payload: t.json('payload'),
    /** External message ID from the provider (for tracking delivery). */
    externalId: t.text('external_id', { length: 256 }),
    /** Status: 'queued', 'sent', 'delivered', 'read', or 'failed'. */
    status: t
      .enum('status', ['queued', 'sent', 'delivered', 'read', 'failed'])
      .notNull()
      .default('queued'),
    /** Error message if status is 'failed'. */
    errorMessage: t.text('error_message', { length: 1024 }),
    /** Idempotency key to prevent duplicate sends. */
    idempotencyKey: t.text('idempotency_key', { length: 256 }),
    /** Timestamp from the provider. */
    receivedAt: t.timestamp('received_at'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [
    t.index('messages_conversation_idx').on(cols.conversationId),
    t.index('messages_direction_status_idx').on(cols.direction, cols.status),
    t.index('messages_external_id_idx').on(cols.externalId),
    t.index('messages_idempotency_key_idx').on(cols.idempotencyKey),
    t.index('messages_received_at_idx').on(cols.receivedAt),
  ],
);

/**
 * An attachment (file) to a message (image, video, document).
 * Files are stored in the storage layer; this records the association.
 */
export const messageAttachments = t.table(
  'message_attachments',
  {
    id: t.id(),
    messageId: t
      .uuidRef('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    /** File type: 'image', 'video', 'audio', 'document'. */
    type: t.enum('type', ['image', 'video', 'audio', 'document']).notNull(),
    /** MIME type of the file. */
    mimeType: t.text('mime_type', { length: 64 }),
    /** File size in bytes. */
    size: t.integer('size'),
    /** Signed URL to download the file from storage. */
    url: t.text('url', { length: 2048 }),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [t.index('message_attachments_message_idx').on(cols.messageId)],
);

/**
 * A WhatsApp template synced from the WABA.
 * Used for sending template messages outside the 24h window.
 */
export const waTemplates = t.table(
  'wa_templates',
  {
    id: t.id(),
    channelId: t
      .uuidRef('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    /** Template name (e.g., 'otp_code'). */
    name: t.text('name', { length: 256 }).notNull(),
    /** Language code (e.g., 'en_US'). */
    languageCode: t.text('language_code', { length: 5 }).notNull().default('en'),
    /** Status: 'approved', 'rejected', 'pending', 'disabled', 'paused'. */
    status: t
      .enum('status', ['approved', 'rejected', 'pending', 'disabled', 'paused'])
      .notNull()
      .default('pending'),
    /** Category: 'MARKETING', 'AUTHENTICATION', 'UTILITY'. */
    category: t.text('category', { length: 64 }),
    /** Number of parameters in the template. */
    parameterCount: t.integer('parameter_count').default(0),
    /** Synced from WABA; null if creation failed. */
    externalId: t.text('external_id', { length: 256 }),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [
    t
      .unique('wa_templates_channel_name_language_uq')
      .on(cols.channelId, cols.name, cols.languageCode),
    t.index('wa_templates_status_idx').on(cols.status),
  ],
);
