/**
 * Inbox API schemas (spec §13.5, §13.6)
 */

import { Type } from '@sinclair/typebox';

import { LocaleTag, TranslatableText } from '@mjolnir/schemas';

/**
 * A translatable field (spec §15.4): the plain original, or `{ text, locale, translations }` when
 * the client asked with `?translate=<locale>`.
 */
const TranslatableField = Type.Union([Type.String(), TranslatableText]);

export const Contact = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    name: Type.Optional(Type.String()),
    picture: Type.Optional(Type.String({ format: 'uri' })),
    sourceLocale: Type.Optional(Type.String({ pattern: '^[a-z]{2}$' })),
    timezone: Type.Optional(Type.String()),
    notes: Type.Optional(TranslatableField),
    /** Source locale of `notes` (detected or the author's). */
    notesLocale: Type.Optional(Type.String()),
    createdAt: Type.String({ format: 'date-time' }),
    updatedAt: Type.String({ format: 'date-time' }),
  },
  { $id: 'Contact' },
);

export const Message = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    direction: Type.Enum({ inbound: 'inbound', outbound: 'outbound' }),
    type: Type.Enum({
      text: 'text',
      image: 'image',
      video: 'video',
      audio: 'audio',
      document: 'document',
      sticker: 'sticker',
      location: 'location',
      template: 'template',
      interactive: 'interactive',
      reaction: 'reaction',
      unsupported: 'unsupported',
    }),
    body: Type.Optional(TranslatableField),
    /** Source locale of `body` (detected, the contact's, or the author's). */
    bodyLocale: Type.Optional(Type.String()),
    status: Type.Enum({
      queued: 'queued',
      sent: 'sent',
      delivered: 'delivered',
      read: 'read',
      failed: 'failed',
    }),
    createdAt: Type.String({ format: 'date-time' }),
    updatedAt: Type.String({ format: 'date-time' }),
  },
  { $id: 'Message' },
);

export const Conversation = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    contactId: Type.String({ format: 'uuid' }),
    channelId: Type.String({ format: 'uuid' }),
    status: Type.Enum({ open: 'open', closed: 'closed' }),
    assignedToId: Type.Optional(Type.String({ format: 'uuid' })),
    lastMessageAt: Type.Optional(Type.String({ format: 'date-time' })),
    windowExpiresAt: Type.Optional(Type.String({ format: 'date-time' })),
    unreadCount: Type.Number(),
    /** With `search`: whether the term matched an original body or only a translation (§15.4). */
    searchMatch: Type.Optional(Type.Enum({ original: 'original', translation: 'translation' })),
    createdAt: Type.String({ format: 'date-time' }),
    updatedAt: Type.String({ format: 'date-time' }),
  },
  { $id: 'Conversation' },
);

export const ConversationDetail = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    contact: Type.Ref(Contact),
    channelId: Type.String({ format: 'uuid' }),
    status: Type.Enum({ open: 'open', closed: 'closed' }),
    assignedToId: Type.Optional(Type.String({ format: 'uuid' })),
    lastMessageAt: Type.Optional(Type.String({ format: 'date-time' })),
    windowExpiresAt: Type.Optional(Type.String({ format: 'date-time' })),
    unreadCount: Type.Number(),
    messages: Type.Array(Type.Ref(Message)),
    createdAt: Type.String({ format: 'date-time' }),
    updatedAt: Type.String({ format: 'date-time' }),
  },
  { $id: 'ConversationDetail' },
);

export const ConversationsListQuery = Type.Object(
  {
    channel: Type.Optional(Type.String({ format: 'uuid' })),
    status: Type.Optional(Type.Enum({ open: 'open', closed: 'closed' })),
    assignee: Type.Optional(Type.String({ format: 'uuid' })),
    unread: Type.Optional(Type.Boolean()),
    search: Type.Optional(Type.String({ maxLength: 256 })),
    cursor: Type.Optional(Type.String()),
    limit: Type.Optional(Type.Number({ default: 25, minimum: 1, maximum: 100 })),
  },
  { $id: 'ConversationsListQuery' },
);

/** `?translate=<locale>` on the detail routes (spec §15.4). */
export const TranslateQuery = Type.Object({ translate: Type.Optional(LocaleTag) });

export const SendMessageBody = Type.Object(
  {
    type: Type.Enum({ text: 'text', template: 'template' }),
    text: Type.Optional(Type.String()),
    template: Type.Optional(
      Type.Object({
        name: Type.String(),
        languageCode: Type.String(),
        parameters: Type.Array(Type.String()),
      }),
    ),
    attachments: Type.Optional(
      Type.Array(
        Type.Object({
          url: Type.String({ format: 'uri' }),
          type: Type.String(),
        }),
      ),
    ),
    /**
     * Set when `text` is a translation of what the agent wrote (composer option "translate my
     * reply"): the agent's own text is kept as the reviewed translation into its locale, and
     * `text` is stored as the message body in the contact's locale (spec §15.4).
     */
    original: Type.Optional(
      Type.Object({ text: Type.String({ minLength: 1 }), locale: LocaleTag }),
    ),
  },
  { $id: 'SendMessageBody' },
);

export const TranslateReplyBody = Type.Object(
  { text: Type.String({ minLength: 1, maxLength: 4096 }) },
  { $id: 'TranslateReplyBody' },
);

export const TranslateReplyResult = Type.Object(
  {
    text: Type.String(),
    sourceLocale: Type.String(),
    targetLocale: Type.String(),
  },
  { $id: 'TranslateReplyResult' },
);

export const AssignConversationBody = Type.Object(
  {
    userId: Type.Optional(Type.String({ format: 'uuid' })),
  },
  { $id: 'AssignConversationBody' },
);

export const UpdateConversationBody = Type.Object(
  {
    status: Type.Optional(Type.Enum({ open: 'open', closed: 'closed' })),
    assignedToId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
  },
  { $id: 'UpdateConversationBody' },
);

export const UpdateContactBody = Type.Object(
  {
    name: Type.Optional(Type.String()),
    sourceLocale: Type.Optional(Type.String({ pattern: '^[a-z]{2}$' })),
    timezone: Type.Optional(Type.String()),
    notes: Type.Optional(Type.String()),
  },
  { $id: 'UpdateContactBody' },
);

export const MergeContactBody = Type.Object(
  {
    sourceContactId: Type.String({ format: 'uuid' }),
  },
  { $id: 'MergeContactBody' },
);
