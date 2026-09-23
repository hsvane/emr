/**
 * Facebook Messenger messaging connector (spec §13.5)
 *
 * - Send text and media messages to Page subscribers
 * - Parse inbound messages from webhooks
 * - Handle delivery and read status updates
 */

import { aad, decrypt, type KeyProvider } from '@mjolnir/crypto';

import type { MetaGraphClient } from './graph.js';
import type {
  MessagingConnector,
  ChannelRecord,
  NormalizedInbound,
  SendResult,
  SendOpts,
} from '../core/index.js';
import { ProviderError } from '../core/index.js';

export interface MessengerConnectorConfig {
  graphClient: MetaGraphClient;
  /** Decrypts `channel.accessTokenEnc` (AAD `channels|access_token_enc|<channelId>`, spec §14.4). */
  keys: KeyProvider;
}

/**
 * Facebook Messenger messaging connector.
 * Uses a page token to send and receive messages.
 */
export class MessengerMessagingConnector implements MessagingConnector {
  private config: MessengerConnectorConfig;

  constructor(config: MessengerConnectorConfig) {
    this.config = config;
  }

  /** Decrypts the channel's access token. Never logged (CLAUDE.md rule 7). */
  private getToken(channel: ChannelRecord): string {
    return decrypt(
      this.config.keys,
      channel.accessTokenEnc,
      aad('channels', 'access_token_enc', channel.id),
    ) as string;
  }

  /**
   * Send a text message to a Messenger user.
   */
  async sendText(
    channel: ChannelRecord,
    to: string,
    text: string,
    opts?: SendOpts,
  ): Promise<SendResult> {
    const token = this.getToken(channel);

    const body: Record<string, unknown> = {
      recipient: { id: to },
      message: { text },
      messaging_type: 'RESPONSE',
    };

    if (opts?.idempotencyKey) {
      body.tag = opts.idempotencyKey;
    }

    const response = await this.config.graphClient.request<{ message_id: string }>({
      method: 'POST',
      path: `/${channel.externalId}/messages`,
      accessToken: token,
      body,
    });

    if (response.error) {
      const code = response.error.code || response.error.type;
      const retryable = code === 429 || (code as number) >= 500;
      throw new ProviderError(response.error.message, String(code), retryable);
    }

    if (!response.data?.message_id) {
      throw new Error('Messenger send text failed: no message ID returned');
    }

    return {
      externalId: response.data.message_id,
      timestamp: new Date(),
    };
  }

  /**
   * Send a media attachment to a Messenger user.
   */
  async sendMedia(
    channel: ChannelRecord,
    to: string,
    media: { type: string; url: string },
    opts?: SendOpts,
  ): Promise<SendResult> {
    const token = this.getToken(channel);

    const attachmentType = this.mapMediaType(media.type);
    if (!attachmentType) {
      throw new ProviderError(`Unsupported media type: ${media.type}`, 'invalid_media_type', false);
    }

    const body: Record<string, unknown> = {
      recipient: { id: to },
      message: {
        attachment: {
          type: attachmentType,
          payload: {
            url: media.url,
          },
        },
      },
      messaging_type: 'RESPONSE',
    };

    if (opts?.idempotencyKey) {
      body.tag = opts.idempotencyKey;
    }

    const response = await this.config.graphClient.request<{ message_id: string }>({
      method: 'POST',
      path: `/${channel.externalId}/messages`,
      accessToken: token,
      body,
    });

    if (response.error) {
      const code = response.error.code || response.error.type;
      const retryable = code === 429 || (code as number) >= 500;
      throw new ProviderError(response.error.message, String(code), retryable);
    }

    if (!response.data?.message_id) {
      throw new Error('Messenger send media failed: no message ID returned');
    }

    return {
      externalId: response.data.message_id,
      timestamp: new Date(),
    };
  }

  /**
   * Messenger doesn't support template sending through the API.
   */
  async sendTemplate(): Promise<SendResult> {
    throw new ProviderError('Messenger does not support template sending', 'not_supported', false);
  }

  /**
   * Mark a message as read.
   */
  async markRead(_channel: ChannelRecord, _messageId: string): Promise<void> {
    // Messenger doesn't have a direct mark-as-read API; delivery tracking is automatic.
  }

  /**
   * Parse webhook entries from Messenger into normalized inbounds.
   */
  async parseInbound(
    entry: Record<string, unknown>,
    _channel?: ChannelRecord,
  ): Promise<NormalizedInbound[]> {
    const results: NormalizedInbound[] = [];

    // Messenger webhook entry structure:
    // { messaging: [{ sender: {id}, recipient: {id}, timestamp, message: {...}, delivery: {...}, read: {...} }] }

    const messaging = entry.messaging as Array<Record<string, unknown>> | undefined;
    if (!messaging) return results;

    for (const event of messaging) {
      const sender = (event.sender as Record<string, unknown> | undefined)?.id as
        string | undefined;
      const timestamp = event.timestamp as number | undefined;

      if (!sender || !timestamp) continue;

      const ts = new Date(timestamp);

      if (event.message) {
        const msg = event.message as Record<string, unknown>;
        const inbound: NormalizedInbound = {
          type: 'message',
          contactId: sender,
          messageId: (msg.mid as string) || `${sender}-${timestamp}`,
          timestamp: ts,
        };

        if (msg.text) {
          inbound.messageType = 'text';
          inbound.messageText = msg.text as string;
        } else if (msg.attachments) {
          const attachments = msg.attachments as Array<{
            type: string;
            payload?: Record<string, unknown>;
          }>;
          if (attachments.length > 0) {
            const att = attachments[0];
            if (att) {
              const type = att.type;

              if (type === 'image') {
                inbound.messageType = 'image';
              } else if (type === 'video') {
                inbound.messageType = 'video';
              } else if (type === 'audio') {
                inbound.messageType = 'audio';
              } else if (type === 'file') {
                inbound.messageType = 'document';
              } else {
                inbound.messageType = 'unsupported';
              }

              const url = (att.payload?.url as string) || '';
              if (url) {
                inbound.attachments = [{ url, type }];
              }
            }
          }
        } else {
          inbound.messageType = 'unsupported';
        }

        results.push(inbound);
      } else if (event.delivery) {
        const delivery = event.delivery as Record<string, unknown>;
        const mids = delivery.mids as string[] | undefined;

        if (mids) {
          for (const mid of mids) {
            results.push({
              type: 'status',
              contactId: sender,
              messageId: mid,
              status: 'delivered',
              timestamp: ts,
            });
          }
        }
      } else if (event.read) {
        const read = event.read as Record<string, unknown>;
        const watermark = read.watermark as number | undefined;

        if (watermark) {
          results.push({
            type: 'status',
            contactId: sender,
            messageId: `${sender}-watermark-${watermark}`,
            status: 'read',
            timestamp: ts,
          });
        }
      }
    }

    return results;
  }

  /**
   * Map MIME type to Messenger attachment type.
   */
  private mapMediaType(mimeType: string): string | null {
    if (mimeType.startsWith('image/')) return 'image';
    if (mimeType.startsWith('video/')) return 'video';
    if (mimeType.startsWith('audio/')) return 'audio';
    return 'file';
  }
}
