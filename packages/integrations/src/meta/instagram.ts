/**
 * Instagram messaging connector (spec §13.5)
 *
 * - Send direct messages to Instagram users
 * - Parse inbound DMs from webhooks
 * - Handle delivery and read status updates
 *
 * Publishing (Stage 8) is not implemented here.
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

export interface InstagramConnectorConfig {
  graphClient: MetaGraphClient;
  /** Decrypts `channel.accessTokenEnc` (AAD `channels|access_token_enc|<channelId>`, spec §14.4). */
  keys: KeyProvider;
}

/**
 * Instagram Direct Message connector.
 * Uses the Instagram API to send and receive DMs.
 */
export class InstagramMessagingConnector implements MessagingConnector {
  private config: InstagramConnectorConfig;

  constructor(config: InstagramConnectorConfig) {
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
   * Send a text DM to an Instagram user.
   */
  async sendText(
    channel: ChannelRecord,
    to: string,
    text: string,
    opts?: SendOpts,
  ): Promise<SendResult> {
    const token = this.getToken(channel);

    const body: Record<string, unknown> = {
      recipient: { username: to },
      message: text,
    };

    if (opts?.idempotencyKey) {
      body.idempotency_key = opts.idempotencyKey;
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
      throw new Error('Instagram send text failed: no message ID returned');
    }

    return {
      externalId: response.data.message_id,
      timestamp: new Date(),
    };
  }

  /**
   * Send a media attachment via Instagram DM.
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
      recipient: { username: to },
      media_type: attachmentType,
      media_url: media.url,
    };

    if (opts?.idempotencyKey) {
      body.idempotency_key = opts.idempotencyKey;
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
      throw new Error('Instagram send media failed: no message ID returned');
    }

    return {
      externalId: response.data.message_id,
      timestamp: new Date(),
    };
  }

  /**
   * Instagram DMs don't support template sending.
   */
  async sendTemplate(): Promise<SendResult> {
    throw new ProviderError('Instagram does not support template sending', 'not_supported', false);
  }

  /**
   * Mark a DM as read.
   */
  async markRead(_channel: ChannelRecord, _messageId: string): Promise<void> {
    // Instagram doesn't expose a direct mark-as-read API in the DM context.
  }

  /**
   * Parse webhook entries from Instagram into normalized inbounds.
   */
  async parseInbound(
    entry: Record<string, unknown>,
    _channel?: ChannelRecord,
  ): Promise<NormalizedInbound[]> {
    const results: NormalizedInbound[] = [];

    // Instagram DM webhook entry structure:
    // { messaging: [{ sender: {id}, recipient: {id}, timestamp, message: {...}, delivery: {...} }] }

    const messaging = entry.messaging as Array<Record<string, unknown>> | undefined;
    if (!messaging) return results;

    for (const event of messaging) {
      const sender = (event.sender as Record<string, unknown> | undefined)?.id as
        string | undefined;
      const timestamp = event.timestamp as number | undefined;

      if (!sender || !timestamp) continue;

      const ts = new Date(timestamp * 1000);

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
            media?: Record<string, unknown>;
          }>;
          if (attachments.length > 0) {
            const att = attachments[0];
            if (att) {
              const type = att.type;

              if (type === 'image') {
                inbound.messageType = 'image';
              } else if (type === 'video') {
                inbound.messageType = 'video';
              } else if (type === 'media') {
                inbound.messageType = 'image'; // Fallback
              } else {
                inbound.messageType = 'unsupported';
              }

              const media = att.media as Record<string, Record<string, string>> | undefined;
              const imageUrl = media?.image_data?.url as string | undefined;
              const videoUrl = media?.video_data?.url as string | undefined;
              const url = imageUrl || videoUrl || '';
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
      }
    }

    return results;
  }

  /**
   * Map MIME type to Instagram media type.
   */
  private mapMediaType(mimeType: string): string | null {
    if (mimeType.startsWith('image/')) return 'image';
    if (mimeType.startsWith('video/')) return 'video';
    return null;
  }
}
