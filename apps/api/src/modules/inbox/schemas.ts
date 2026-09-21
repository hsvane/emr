/**
 * Inbox API schemas (spec §13.5, §13.6)
 */

import { Type } from '@sinclair/typebox';

export const Contact = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    name: Type.Optional(Type.String()),
    picture: Type.Optional(Type.String({ format: 'uri' })),
    sourceLocale: Type.Optional(Type.String({ pattern: '^[a-z]{2}$' })),
    timezone: Type.Optional(Type.String()),
    notes: Type.Optional(Type.String()),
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
    body: Type.Optional(Type.String()),
    status: Type.Enum({ queued: 'queued', sent: 'sent', delivered: 'delivered', read: 'read', failed: 'failed' }),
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
    attachments: Type.Optional(Type.Array(Type.Object({
      url: Type.String({ format: 'uri' }),
      type: Type.String(),
    }))),
  },
  { $id: 'SendMessageBody' },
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
