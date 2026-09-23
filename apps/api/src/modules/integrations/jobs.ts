/**
 * Integrations jobs (spec §12.5, §12.6, §13.9)
 *
 * - `webhooks.meta`: Process inbound Meta webhooks (messages, status updates, etc)
 * - `messaging.send`: Send outbound messages through connectors
 * - `channels.token_check`: Daily cron to check token validity and expiry
 */

import { eq, and } from 'drizzle-orm';

import { decrypt, aad } from '@mjolnir/crypto';
import { newId } from '@mjolnir/db';
import {
  channels,
  conversations,
  contacts,
  contactIdentities,
  messages,
  messageAttachments,
} from '@mjolnir/db/schema/tenant';
import { emailMessage } from '@mjolnir/email-templates';
import {
  MetaGraphClient,
  WhatsAppMessagingConnector,
  MessengerMessagingConnector,
  InstagramMessagingConnector,
  ProviderError,
} from '@mjolnir/integrations';

import { getChannelById } from './repository.js';
import { handleDeauthorize, handleDataDeletion } from './service.js';
import { topics } from '../../jobs/runtime.js';
import { defineCron, defineJob } from '../../lib/jobs-registry.js';
import { sendEmail } from '../../lib/mailer.js';
import { safeFetch } from '../../lib/safe-fetch.js';
import { panelLink } from '../../lib/urls.js';
import { findUserById } from '../auth/repository.js';
import {
  updateMessageStatus,
  getWATemplateByName,
  getWATemplatesByName,
  updateWATemplate,
} from '../inbox/repository.js';
import { afterTranslatableWrite, detectSourceLocale } from '../translations/hooks.js';
import { listActiveOwnerIds } from '../users/repository.js';

export interface WebhooksMetaPayload extends Record<string, unknown> {
  tenantId: string;
  channelId: string;
  entry: Record<string, unknown>;
}

export interface MessagingSendPayload extends Record<string, unknown> {
  tenantId: string;
  conversationId: string;
  messageId: string;
  externalId?: string;
}

/** Tenant-scoped (via `ctx.cache`) running count of webhook deliveries dropped for a suspended tenant. */
/** `contacts.source_locale` is `varchar(5)`; longer tags (`zh-Hant`) stay on the message only. */
const CONTACT_LOCALE_LENGTH = 5;
const SUSPENDED_WEBHOOK_DROP_CACHE_KEY = 'integrations:webhooks:suspended_dropped_count';
const SUSPENDED_WEBHOOK_DROP_TTL_SECONDS = 30 * 24 * 60 * 60;

/**
 * Process inbound Meta webhook events (WhatsApp, Messenger, Instagram)
 * Parses the entry, creates/updates contacts and conversations, downloads media,
 * and emits inbox.message events.
 */
export const webhooksMeta = defineJob<WebhooksMetaPayload>({
  name: 'webhooks.meta',
  queue: 'webhooks',
  maxAttempts: 3,
  async handler(ctx, payload, job) {
    ctx.log.debug({ payload }, 'Processing Meta webhook');

    // Load the channel to get the connector type
    const channel = await getChannelById(ctx.db.read, payload.channelId);
    if (!channel) {
      ctx.log.warn({ channelId: payload.channelId }, 'Channel not found for webhook');
      return; // Drop the job; channel was deleted
    }

    // Check if tenant is suspended: acknowledge without processing, but keep a running count of
    // dropped deliveries (plan §"Suspended tenants: acknowledged and dropped with a counter").
    if (ctx.tenant.status === 'suspended') {
      const dropped = ((await ctx.cache.get<number>(SUSPENDED_WEBHOOK_DROP_CACHE_KEY)) ?? 0) + 1;
      await ctx.cache.set(
        SUSPENDED_WEBHOOK_DROP_CACHE_KEY,
        dropped,
        SUSPENDED_WEBHOOK_DROP_TTL_SECONDS,
      );
      ctx.log.warn(
        { tenantId: ctx.tenant.id, channelId: channel.id, dropped },
        'Webhook received for suspended tenant; acking without processing',
      );
      return;
    }

    // Parse the webhook entry with appropriate connector
    const graphClient = new MetaGraphClient({
      appId: job.services.config.META_APP_ID,
      appSecret: job.services.config.META_APP_SECRET,
      version: job.services.config.META_GRAPH_VERSION,
      logger: ctx.log,
      fetch: (url, init) => safeFetch(url, init),
    });

    let connector:
      WhatsAppMessagingConnector | MessengerMessagingConnector | InstagramMessagingConnector;
    switch (channel.type) {
      case 'whatsapp':
        connector = new WhatsAppMessagingConnector({ graphClient, keys: job.services.data.keys });
        break;
      case 'facebook':
        connector = new MessengerMessagingConnector({ graphClient, keys: job.services.data.keys });
        break;
      case 'instagram':
        connector = new InstagramMessagingConnector({ graphClient, keys: job.services.data.keys });
        break;
      default:
        ctx.log.warn({ channelType: channel.type }, 'Unknown channel type');
        return;
    }

    const inbounds = await connector.parseInbound(payload.entry, channel);

    // Process each inbound message/status in a transaction
    for (const inbound of inbounds) {
      try {
        if (
          inbound.type === 'message' &&
          inbound.contactId &&
          inbound.messageId &&
          inbound.timestamp
        ) {
          const contactIdFromInbound = inbound.contactId; // Already type-guarded as non-undefined
          // The language of the text, when confidently detected (spec §15.4): it becomes the
          // message's source locale and the contact's locale. Detected before the transaction,
          // since it may ask the provider for its locale list.
          const detection = inbound.messageText
            ? await detectSourceLocale(ctx, job.services.config, inbound.messageText, '')
            : null;
          const detectedLocale = detection?.detected ? detection.locale : null;
          let translatableMessage: { id: string; locale: string | null } | null = null;
          await ctx.db.transaction(async (tx) => {
            // Check if contact identity already exists
            const existingIdentityRows = await tx
              .select()
              .from(contactIdentities)
              .where(
                and(
                  eq(contactIdentities.channelId, channel.id),
                  eq(contactIdentities.externalContactId, contactIdFromInbound),
                ),
              )
              .limit(1);

            const existingIdentity = existingIdentityRows[0];

            let contact;
            if (existingIdentity) {
              // Use existing contact
              const contactRows = await tx
                .select()
                .from(contacts)
                .where(eq(contacts.id, existingIdentity.contactId))
                .limit(1);
              contact = contactRows[0];
            } else {
              // Create new contact
              const contactId = newId();
              const sourceLocaleFromPayload = (
                inbound.messagePayload &&
                typeof inbound.messagePayload === 'object' &&
                'locale' in inbound.messagePayload
                  ? (inbound.messagePayload as Record<string, unknown>).locale
                  : 'en'
              ) as string;

              await tx.insert(contacts).values({
                id: contactId,
                name: inbound.contactName || contactIdFromInbound,
                picture: inbound.contactPicture || null,
                sourceLocale: sourceLocaleFromPayload,
                timezone: null,
                notes: null,
                createdAt: new Date(),
                updatedAt: new Date(),
              });

              // Get the created contact
              const createdContacts = await tx
                .select()
                .from(contacts)
                .where(eq(contacts.id, contactId))
                .limit(1);
              contact = createdContacts[0];
            }

            if (!existingIdentity && contact) {
              // Upsert contact identity
              await tx.insert(contactIdentities).values({
                id: newId(),
                contactId: contact.id,
                channelId: channel.id,
                externalContactId: contactIdFromInbound,
                externalPlatformId: channel.externalPlatformId || channel.externalId,
                createdAt: new Date(),
              });
            }

            if (!contact) {
              ctx.log.warn({ contactIdFromInbound }, 'Failed to get or create contact');
              return;
            }

            if (
              detectedLocale &&
              detectedLocale !== contact.sourceLocale &&
              detectedLocale.length <= CONTACT_LOCALE_LENGTH
            ) {
              await tx
                .update(contacts)
                .set({ sourceLocale: detectedLocale, updatedAt: new Date() })
                .where(eq(contacts.id, contact.id));
            }
            const bodyLocale = detectedLocale ?? contact.sourceLocale ?? null;

            // Upsert conversation
            const now = new Date();
            const windowExpires = new Date(now.getTime() + 24 * 60 * 60 * 1000); // 24h window
            const actualContactId = contact.id;

            const convRows = await tx
              .select()
              .from(conversations)
              .where(
                and(
                  eq(conversations.contactId, actualContactId),
                  eq(conversations.channelId, channel.id),
                ),
              )
              .limit(1);

            const existingConv = convRows[0];
            const conversationId: string = existingConv?.id ?? newId();
            if (!existingConv) {
              await tx.insert(conversations).values({
                id: conversationId,
                contactId: actualContactId,
                channelId: channel.id,
                status: 'open',
                assignedToId: null,
                lastMessageAt: now,
                windowExpiresAt: windowExpires,
                unreadCount: 1,
                createdAt: now,
                updatedAt: now,
              });
            } else {
              // Update conversation
              await tx
                .update(conversations)
                .set({
                  lastMessageAt: inbound.timestamp,
                  windowExpiresAt: windowExpires,
                  unreadCount: existingConv.unreadCount + 1,
                  updatedAt: now,
                })
                .where(eq(conversations.id, conversationId));
            }

            // Create message record
            const messageId = newId();
            const messageType = inbound.messageType || 'unsupported';
            const messageText = inbound.messageText || null;

            await tx.insert(messages).values({
              id: messageId,
              conversationId,
              direction: 'inbound',
              type: messageType,
              body: messageText,
              bodyLocale: messageText ? bodyLocale : null,
              payload: inbound.messagePayload || null,
              externalId: inbound.messageId,
              status: 'queued',
              errorMessage: null,
              idempotencyKey: inbound.messageId,
              receivedAt: inbound.timestamp,
              createdAt: now,
              updatedAt: now,
            });

            // Download media attachments if present
            if (inbound.attachments && inbound.attachments.length > 0) {
              for (const attachment of inbound.attachments) {
                try {
                  const response = await safeFetch(attachment.url, {
                    maxBodyBytes: 50 * 1024 * 1024,
                    ...(attachment.headers ? { headers: attachment.headers } : {}),
                  });
                  if (!response.ok) {
                    ctx.log.warn(
                      { url: attachment.url, status: response.status },
                      'Failed to download attachment',
                    );
                    continue;
                  }

                  const buffer = await response.arrayBuffer();
                  const storageKey = `inbox/${ctx.tenant.id}/${channel.id}/${inbound.messageId}/${newId()}`;
                  await ctx.storage.put(storageKey, Buffer.from(buffer), {
                    contentType: attachment.type,
                  });

                  const signedUrl =
                    ctx.storage.kind === 's3'
                      ? (await ctx.storage.signedUrl(storageKey, {
                          expiresIn: 7 * 24 * 60 * 60,
                        })) || `/files/${storageKey}`
                      : `/files/${storageKey}`;

                  let attType: 'image' | 'video' | 'audio' | 'document' = 'document';
                  if (attachment.type.startsWith('image/')) attType = 'image';
                  else if (attachment.type.startsWith('video/')) attType = 'video';
                  else if (attachment.type.startsWith('audio/')) attType = 'audio';

                  await tx.insert(messageAttachments).values({
                    id: newId(),
                    messageId,
                    type: attType,
                    mimeType: attachment.type,
                    size: buffer.byteLength,
                    url: signedUrl,
                    createdAt: new Date(),
                  });
                } catch (error) {
                  ctx.log.warn(
                    {
                      url: attachment.url,
                      error: error instanceof Error ? error.message : String(error),
                    },
                    'Failed to process attachment',
                  );
                }
              }
            }

            if (messageText) translatableMessage = { id: messageId, locale: bodyLocale };

            // Audit the message creation
            await ctx.audit({
              action: 'inbox.message.received',
              entityType: 'message',
              entityId: messageId,
              after: {
                type: messageType,
                direction: 'inbound',
                contactId: actualContactId,
                conversationId,
              },
            });

            // Real-time UI update: publish on the tenant's inbox topic, consumed by `GET /v1/events`
            // (apps/api/src/modules/jobs/sse.ts) so open panel tabs refresh the conversation live.
            await job.services.stores.bus.publish(topics.tenantInbox(ctx.tenant.id), {
              type: 'message',
              contactId: actualContactId,
              conversationId,
              messageId,
            });
          });
          // After the commit, so the translation job finds the message (eager mode, §15.4).
          const written = translatableMessage as { id: string; locale: string | null } | null;
          if (written) {
            await afterTranslatableWrite(ctx, job.services.config, {
              entityType: 'message',
              entityId: written.id,
              field: 'body',
              sourceLocale: written.locale,
            });
          }
        } else if (inbound.type === 'status' && inbound.messageId && inbound.status) {
          // Handle status update (delivered, read, failed)
          const externalMessageId = inbound.messageId;
          const statusUpdate = inbound.status;
          await ctx.db.transaction(async (tx) => {
            const msgRows = await tx
              .select()
              .from(messages)
              .where(eq(messages.externalId, externalMessageId))
              .limit(1);

            const msgRow = msgRows[0];
            if (msgRow) {
              await tx
                .update(messages)
                .set({
                  status: statusUpdate,
                  updatedAt: new Date(),
                })
                .where(eq(messages.id, msgRow.id));

              await ctx.audit({
                action: 'inbox.message.status_update',
                entityType: 'message',
                entityId: msgRow.id,
                after: { status: statusUpdate },
              });
            }
          });
        } else if (
          inbound.type === 'status' &&
          inbound.templateStatusName &&
          inbound.templateStatusStatus
        ) {
          // Template status update (approved/rejected/paused/disabled), e.g. from Meta's
          // `message_template_status_update` webhook field. No `messageId` on this shape, so it
          // never satisfies the message-status branch above and falls through to here instead.
          const templateName = inbound.templateStatusName;
          const rawStatus = inbound.templateStatusStatus.toLowerCase();
          const status = (
            ['approved', 'rejected', 'pending', 'disabled', 'paused'].includes(rawStatus)
              ? rawStatus
              : 'pending'
          ) as 'approved' | 'rejected' | 'pending' | 'disabled' | 'paused';

          const templates = inbound.templateStatusLanguage
            ? await (async () => {
                const tpl = await getWATemplateByName(
                  ctx.db.read,
                  channel.id,
                  templateName,
                  inbound.templateStatusLanguage as string,
                );
                return tpl ? [tpl] : [];
              })()
            : await getWATemplatesByName(ctx.db.read, channel.id, templateName);

          if (templates.length === 0) {
            ctx.log.warn(
              { templateName, channelId: channel.id },
              'Template status update for unknown template; dropping',
            );
          }

          for (const tpl of templates) {
            await ctx.db.transaction(async () => {
              await updateWATemplate(ctx.db.write, tpl.id, {
                status,
                category: tpl.category,
                parameterCount: tpl.parameterCount,
                externalId: tpl.externalId,
              });
              await ctx.audit({
                action: 'channel.template.status_update',
                entityType: 'wa_template',
                entityId: tpl.id,
                before: { status: tpl.status },
                after: { status },
              });
            });
          }
        }
      } catch (error) {
        ctx.log.error(
          { error: error instanceof Error ? error.message : String(error), inbound },
          'Failed to process inbound message',
        );
        // Continue processing other inbounds
      }
    }
  },
});

export interface WebhooksMetaDeauthorizePayload extends Record<string, unknown> {
  tenantId: string;
  externalId: string;
}

/**
 * Process a Meta deauthorize callback for one tenant: disables the channel and removes its
 * webhook route. Runs as a job because the webhook route itself has no resolved tenant `ctx`
 * (spec §6.3) — the route only resolves *which* tenant owns the asset before enqueueing.
 */
export const webhooksMetaDeauthorize = defineJob<WebhooksMetaDeauthorizePayload>({
  name: 'webhooks.meta.deauthorize',
  queue: 'webhooks',
  maxAttempts: 3,
  async handler(ctx, payload, job) {
    await handleDeauthorize(ctx, payload.externalId, job.services.data.system);
  },
});

export interface WebhooksMetaDataDeletionPayload extends Record<string, unknown> {
  tenantId: string;
  userId: string;
}

/**
 * Records a Meta data-deletion request against the tenant that owns the affected asset. The
 * confirmation code returned to Meta is generated synchronously in the route handler, before
 * the tenant is even known; this job only carries the audited side effect.
 */
export const webhooksMetaDataDeletion = defineJob<WebhooksMetaDataDeletionPayload>({
  name: 'webhooks.meta.data_deletion',
  queue: 'webhooks',
  maxAttempts: 3,
  async handler(ctx, payload) {
    await handleDataDeletion(ctx, payload.userId);
  },
});

/**
 * Provider error codes the connectors are known to throw (`packages/integrations/src/meta/*`)
 * mapped to keys under `inbox:send_errors.*` (spec §15.2). Anything else — arbitrary Graph API
 * error codes Meta may return — falls back to the generic `provider_error` key; the raw provider
 * message is logged for operators but never stored as `messages.errorMessage`, which is
 * user-facing and must come from the i18n catalogs (CLAUDE.md hard rule 9).
 */
const KNOWN_PROVIDER_ERROR_CODES = new Set(['invalid_media_type', 'not_supported']);

function mapProviderErrorCode(code: string | number): string {
  const key = String(code);
  return KNOWN_PROVIDER_ERROR_CODES.has(key) ? key : 'provider_error';
}

/**
 * Send an outbound message through the connector
 * Updates status from delivery webhooks
 */
export const messagingSend = defineJob<MessagingSendPayload>({
  name: 'messaging.send',
  queue: 'messaging',
  maxAttempts: 5,
  async handler(ctx, payload, job) {
    ctx.log.debug({ payload }, 'Sending message');

    // Load message from database
    const msgRows = await ctx.db.read
      .select()
      .from(messages)
      .where(eq(messages.id, payload.messageId))
      .limit(1);

    const msgRow = msgRows[0];
    if (!msgRow) {
      ctx.log.warn({ messageId: payload.messageId }, 'Message not found');
      return; // Drop job; message was deleted
    }

    // Load conversation to get channel and contact
    const convRows = await ctx.db.read
      .select()
      .from(conversations)
      .where(eq(conversations.id, payload.conversationId))
      .limit(1);

    const conv = convRows[0];
    if (!conv) {
      ctx.log.warn({ conversationId: payload.conversationId }, 'Conversation not found');
      await updateMessageStatus(
        ctx.db.write,
        payload.messageId,
        'failed',
        'conversation_not_found',
      );
      return;
    }

    // Load channel
    const channel = await getChannelById(ctx.db.read, conv.channelId);
    if (!channel) {
      ctx.log.warn({ channelId: conv.channelId }, 'Channel not found');
      await updateMessageStatus(ctx.db.write, payload.messageId, 'failed', 'channel_not_found');
      return;
    }

    // Check channel status
    if (channel.status !== 'active') {
      ctx.log.warn(
        { channelId: channel.id, status: channel.status },
        'Channel not active; marking message as failed',
      );
      await updateMessageStatus(ctx.db.write, payload.messageId, 'failed', 'channel_inactive');
      return;
    }

    // Load contact identity
    const identityRows = await ctx.db.read
      .select()
      .from(contactIdentities)
      .where(
        and(
          eq(contactIdentities.contactId, conv.contactId),
          eq(contactIdentities.channelId, channel.id),
        ),
      )
      .limit(1);

    const identity = identityRows[0];
    if (!identity) {
      ctx.log.warn({ conversationId: conv.id }, 'Contact identity not found');
      await updateMessageStatus(
        ctx.db.write,
        payload.messageId,
        'failed',
        'contact_identity_not_found',
      );
      return;
    }

    try {
      // Decrypt access token (validate that it exists; connectors will decrypt via their own logic)
      void decrypt(
        job.services.data.keys,
        channel.accessTokenEnc,
        aad('channels', 'access_token_enc', channel.id),
      );

      // Instantiate graph client and connector
      const graphClient = new MetaGraphClient({
        appId: job.services.config.META_APP_ID,
        appSecret: job.services.config.META_APP_SECRET,
        version: job.services.config.META_GRAPH_VERSION,
        logger: ctx.log,
        fetch: (url, init) => safeFetch(url, init),
      });

      let connector:
        WhatsAppMessagingConnector | MessengerMessagingConnector | InstagramMessagingConnector;
      switch (channel.type) {
        case 'whatsapp':
          connector = new WhatsAppMessagingConnector({ graphClient, keys: job.services.data.keys });
          break;
        case 'facebook':
          connector = new MessengerMessagingConnector({
            graphClient,
            keys: job.services.data.keys,
          });
          break;
        case 'instagram':
          connector = new InstagramMessagingConnector({
            graphClient,
            keys: job.services.data.keys,
          });
          break;
        default:
          throw new Error(`Unknown channel type: ${channel.type}`);
      }

      // Send message based on type
      let externalId: string | null = null;

      if (msgRow.type === 'text' && msgRow.body) {
        const sendOpts = msgRow.idempotencyKey
          ? { idempotencyKey: msgRow.idempotencyKey }
          : undefined;
        const result = await connector.sendText(
          channel,
          identity.externalContactId,
          msgRow.body,
          sendOpts,
        );
        externalId = result.externalId;
      } else if (
        msgRow.type === 'image' ||
        msgRow.type === 'video' ||
        msgRow.type === 'audio' ||
        msgRow.type === 'document'
      ) {
        // Get first attachment URL
        const attachments = await ctx.db.read
          .select()
          .from(messageAttachments)
          .where(eq(messageAttachments.messageId, msgRow.id))
          .limit(1);

        if (!attachments || attachments.length === 0) {
          throw new Error(`No attachment found for ${msgRow.type} message`);
        }

        const attachment = attachments[0];
        if (!attachment || !attachment.url) {
          throw new Error(`Attachment has no URL for ${msgRow.type} message`);
        }

        const sendOpts = msgRow.idempotencyKey
          ? { idempotencyKey: msgRow.idempotencyKey }
          : undefined;
        const result = await connector.sendMedia(
          channel,
          identity.externalContactId,
          {
            type: msgRow.type,
            url: attachment.url,
          },
          sendOpts,
        );
        externalId = result.externalId;
      } else if (msgRow.type === 'template') {
        // Template requires template name and parameters from payload
        if (!msgRow.payload || typeof msgRow.payload !== 'object') {
          throw new Error('Template message missing payload');
        }

        const msgPayload = msgRow.payload as Record<string, unknown>;
        const template = msgPayload?.template as Record<string, unknown> | undefined;
        const templateName = template?.name;
        if (!templateName || typeof templateName !== 'string') {
          throw new Error('Template message missing templateName');
        }
        const languageCode =
          typeof template?.languageCode === 'string' ? template.languageCode : undefined;
        const parameters = Array.isArray(template?.parameters)
          ? (template.parameters as string[])
          : [];

        const sendOpts = msgRow.idempotencyKey
          ? { idempotencyKey: msgRow.idempotencyKey }
          : undefined;
        const result = await connector.sendTemplate(
          channel,
          identity.externalContactId,
          {
            name: templateName,
            ...(languageCode ? { languageCode } : {}),
          },
          parameters,
          sendOpts,
        );
        externalId = result.externalId;
      } else {
        throw new Error(`Unsupported message type for sending: ${msgRow.type}`);
      }

      // Update message with external ID and sent status
      if (externalId) {
        await ctx.db.write
          .update(messages)
          .set({
            externalId,
            status: 'sent',
            updatedAt: new Date(),
          })
          .where(eq(messages.id, payload.messageId));

        await ctx.audit({
          action: 'message.send',
          entityType: 'message',
          entityId: payload.messageId,
          after: { status: 'sent', externalId },
        });
      }
    } catch (error) {
      // Check if error is a ProviderError
      if (error instanceof ProviderError) {
        if (!error.retryable) {
          // Terminal failure: update message status and don't retry. The catalog key goes to the
          // database (user-facing); the raw provider message is only logged.
          const errorKey = mapProviderErrorCode(error.code);
          await updateMessageStatus(ctx.db.write, payload.messageId, 'failed', errorKey);
          await ctx.audit({
            action: 'message.send_failed',
            entityType: 'message',
            entityId: payload.messageId,
            after: { status: 'failed', errorMessage: errorKey },
          });
          ctx.log.warn(
            {
              messageId: payload.messageId,
              errorKey,
              providerCode: error.code,
              providerMessage: error.message,
            },
            'Message send failed (non-retryable)',
          );
          return;
        } else {
          // Retryable error: let job queue handle retry
          ctx.log.warn(
            { messageId: payload.messageId, error: error.message },
            'Message send failed (retrying)',
          );
          throw error;
        }
      }

      // Other errors: check if it looks like a 4xx
      const errorMsg = error instanceof Error ? error.message : String(error);
      const isLikelyClientError =
        errorMsg.includes('4') || errorMsg.includes('invalid') || errorMsg.includes('not found');

      if (isLikelyClientError) {
        // Terminal failure. Not a `ProviderError`, so there's no provider code to map — store the
        // generic catalog key and keep the raw text in the log only.
        await updateMessageStatus(ctx.db.write, payload.messageId, 'failed', 'provider_error');
        await ctx.audit({
          action: 'message.send_failed',
          entityType: 'message',
          entityId: payload.messageId,
          after: { status: 'failed', errorMessage: 'provider_error' },
        });
        ctx.log.warn(
          { messageId: payload.messageId, error: errorMsg },
          'Message send failed (non-retryable)',
        );
        return;
      }

      // Retryable error
      ctx.log.warn(
        { messageId: payload.messageId, error: errorMsg },
        'Message send failed (retrying)',
      );
      throw error;
    }
  },
});

/**
 * Daily cron: check token validity for all active channels
 * Transitions needs_reauth channels, emits events, pauses sending
 */
export const channelTokenCheck = defineCron({
  key: 'channels.token_check',
  scope: 'tenant',
  queue: 'maintenance',
  schedule: '@daily',
  configurable: true,
  tenantAdjustable: false,
  description:
    'Check WhatsApp and Meta channel token validity, mark needs_reauth if expiring soon.',
  async handler(ctx, job) {
    ctx.log.info('Channel token check started');

    try {
      // Load all active channels
      const activeChannels = await ctx.db.read
        .select()
        .from(channels)
        .where(eq(channels.status, 'active'));

      ctx.log.debug({ count: activeChannels.length }, 'Checking token validity for channels');

      let checkedCount = 0;
      let needsReauthCount = 0;

      const graphClient = new MetaGraphClient({
        appId: job.services.config.META_APP_ID,
        appSecret: job.services.config.META_APP_SECRET,
        version: job.services.config.META_GRAPH_VERSION,
        logger: ctx.log,
        fetch: (url, init) => safeFetch(url, init),
      });

      for (const channel of activeChannels) {
        checkedCount++;
        try {
          // Decrypt access token
          const decryptedToken = decrypt(
            job.services.data.keys,
            channel.accessTokenEnc,
            aad('channels', 'access_token_enc', channel.id),
          ) as string;

          // Check token expiry
          const debugInfo = await graphClient.debugToken(decryptedToken);

          // Calculate time until expiry
          const now = Date.now();
          const expiryTime = debugInfo.expires_at * 1000;
          const daysUntilExpiry = (expiryTime - now) / (24 * 60 * 60 * 1000);

          if (daysUntilExpiry < 7 || daysUntilExpiry < 0) {
            // Token expiring within 7 days or already expired
            await ctx.db.write
              .update(channels)
              .set({ status: 'needs_reauth', updatedAt: new Date() })
              .where(eq(channels.id, channel.id));

            needsReauthCount++;

            await ctx.audit({
              action: 'channel.status_transition',
              entityType: 'channel',
              entityId: channel.id,
              before: { status: 'active' },
              after: { status: 'needs_reauth', expiresIn: daysUntilExpiry },
            });

            ctx.log.info(
              { channelId: channel.id, daysUntilExpiry },
              'Channel token expiring soon; marked needs_reauth',
            );

            // Notify tenant admins by email, once (spec §13.9): this branch only runs on the
            // active -> needs_reauth transition itself, since the query above only selects
            // channels still `active`, so an already-reauth channel is never re-notified here.
            const reasonKey =
              daysUntilExpiry < 0
                ? 'channel_reauth.reason_expired'
                : 'channel_reauth.reason_expiring_soon';
            const ownerIds = await listActiveOwnerIds(ctx.db.read);
            for (const ownerId of ownerIds) {
              const owner = await findUserById(ctx.db.read, ownerId);
              if (!owner) continue;
              // Falls back to the tenant's request-context locale when the owner has not set a
              // personal one (same convention as `auth/service.ts`'s invitation email).
              const ownerLocale = owner.locale ?? ctx.locale;
              await sendEmail({ mailers: job.services.mailers, config: job.services.config }, ctx, {
                to: owner.email,
                template: 'channel_reauth',
                locale: ownerLocale,
                params: {
                  channel: channel.name,
                  reason: emailMessage(ownerLocale, reasonKey),
                  link: panelLink(job.services.config, ctx.tenant, '/settings/integrations', {
                    channelId: channel.id,
                  }),
                },
              });
            }
          }
        } catch (error) {
          ctx.log.warn(
            {
              channelId: channel.id,
              error: error instanceof Error ? error.message : String(error),
            },
            'Failed to check token validity',
          );
          // Continue checking other channels
        }
      }

      ctx.log.info({ checkedCount, needsReauthCount }, 'Channel token check completed');
    } catch (error) {
      ctx.log.error(
        { error: error instanceof Error ? error.message : String(error) },
        'Channel token check failed',
      );
      throw error;
    }
  },
});

export default {
  jobs: [webhooksMeta, webhooksMetaDeauthorize, webhooksMetaDataDeletion, messagingSend],
  crons: [channelTokenCheck],
};
