/**
 * WhatsApp messaging connector (spec §13.5, §13.6)
 *
 * - Send text and media messages within the 24-hour customer service window
 * - Send pre-approved templates with parameters
 * - Parse inbound messages from webhooks (text, media, locations, reactions, templates)
 * - Sync templates from the WABA
 * - Handle status updates (sent, delivered, read, failed)
 */

import { aad, decrypt, type KeyProvider } from '@mjolnir/crypto';

import type { MetaGraphClient } from './graph.js';
import type {
  MessagingConnector,
  ChannelRecord,
  NormalizedInbound,
  SendResult,
  TemplateRef,
  SendOpts,
  WATemplate,
} from '../core/index.js';
import { ProviderError } from '../core/index.js';

export interface WhatsAppConnectorConfig {
  graphClient: MetaGraphClient;
  /** Decrypts `channel.accessTokenEnc` (AAD `channels|access_token_enc|<channelId>`, spec §14.4). */
  keys: KeyProvider;
}

/**
 * WhatsApp messaging connector.
 * Requires a system user token or long-lived page token with whatsapp_business_messaging scope.
 */
export class WhatsAppMessagingConnector implements MessagingConnector {
  private config: WhatsAppConnectorConfig;

  constructor(config: WhatsAppConnectorConfig) {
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
   * Send a text message to a WhatsApp contact.
   */
  async sendText(
    channel: ChannelRecord,
    to: string,
    text: string,
    opts?: SendOpts,
  ): Promise<SendResult> {
    const token = this.getToken(channel);

    const response = await this.config.graphClient.request<{ messages: Array<{ id: string }> }>({
      method: 'POST',
      path: `/${channel.externalId}/messages`,
      accessToken: token,
      body: {
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body: text },
        ...(opts?.idempotencyKey ? { wamid: opts.idempotencyKey } : {}),
      },
    });

    if (response.error) {
      const code = response.error.code || response.error.type;
      const retryable = code === 429 || (code as number) >= 500;
      throw new ProviderError(response.error.message, String(code), retryable);
    }

    if (!response.data?.messages?.[0]?.id) {
      throw new Error('WhatsApp send text failed: no message ID returned');
    }

    return {
      externalId: response.data.messages[0].id,
      timestamp: new Date(),
    };
  }

  /**
   * Send a media message (image, video, document, audio).
   */
  async sendMedia(
    channel: ChannelRecord,
    to: string,
    media: { type: string; url: string },
    opts?: SendOpts,
  ): Promise<SendResult> {
    const token = this.getToken(channel);

    const mediaType = this.mapMediaType(media.type);
    if (!mediaType) {
      throw new ProviderError(`Unsupported media type: ${media.type}`, 'invalid_media_type', false);
    }

    const body: Record<string, unknown> = {
      messaging_product: 'whatsapp',
      to,
      type: mediaType,
      [mediaType]: {
        link: media.url,
      },
    };

    if (opts?.idempotencyKey) {
      body.wamid = opts.idempotencyKey;
    }

    const response = await this.config.graphClient.request<{ messages: Array<{ id: string }> }>({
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

    if (!response.data?.messages?.[0]?.id) {
      throw new Error('WhatsApp send media failed: no message ID returned');
    }

    return {
      externalId: response.data.messages[0].id,
      timestamp: new Date(),
    };
  }

  /**
   * Send a pre-approved template message with parameters.
   */
  async sendTemplate(
    channel: ChannelRecord,
    to: string,
    template: TemplateRef,
    parameters: string[],
    opts?: SendOpts,
  ): Promise<SendResult> {
    const token = this.getToken(channel);

    if (template.parameterCount && parameters.length !== template.parameterCount) {
      throw new ProviderError(
        `Template ${template.name} expects ${template.parameterCount} parameters, got ${parameters.length}`,
        'parameter_count_mismatch',
        false,
      );
    }

    const body: Record<string, unknown> = {
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: template.name,
        language: { code: template.languageCode || 'en_US' },
        body: { parameters: parameters.map((p) => ({ type: 'text', text: p })) },
      },
    };

    if (opts?.idempotencyKey) {
      body.wamid = opts.idempotencyKey;
    }

    const response = await this.config.graphClient.request<{ messages: Array<{ id: string }> }>({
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

    if (!response.data?.messages?.[0]?.id) {
      throw new Error('WhatsApp send template failed: no message ID returned');
    }

    return {
      externalId: response.data.messages[0].id,
      timestamp: new Date(),
    };
  }

  /**
   * Mark a message as read.
   */
  async markRead(channel: ChannelRecord, messageId: string): Promise<void> {
    const token = this.getToken(channel);

    const response = await this.config.graphClient.request({
      method: 'POST',
      path: `/${messageId}`,
      accessToken: token,
      body: {
        status: 'read',
      },
    });

    if (response.error) {
      // Log but don't throw; read status is best-effort
    }
  }

  /**
   * Parse webhook entries from WhatsApp into normalized inbounds. `channel` is required to
   * resolve inbound media ids to a short-lived authenticated URL through the Graph API; when
   * omitted, media messages are still normalized but without `attachments` (the caller should
   * always pass it — `webhooks.meta` always has the channel in scope).
   */
  async parseInbound(
    entry: Record<string, unknown>,
    channel?: ChannelRecord,
  ): Promise<NormalizedInbound[]> {
    const results: NormalizedInbound[] = [];

    // WhatsApp webhook entry structure:
    // { changes: [{ field: 'messages', value: { messages: [...], contacts: [...], metadata: {...} } }] }

    const changes = entry.changes as
      Array<{ field: string; value: Record<string, unknown> }> | undefined;
    if (!changes) return results;

    for (const change of changes) {
      if (change.field === 'messages') {
        const value = change.value as Record<string, unknown>;
        const messages = value.messages as Array<Record<string, unknown>> | undefined;

        if (messages) {
          for (const msg of messages) {
            const inbound = await this.normalizeMessage(msg, channel);
            if (inbound) results.push(inbound);
          }
        }

        // Delivery status updates for outbound messages (sent/delivered/read/failed) arrive
        // under the same `field: 'messages'` entry, as `value.statuses` instead of
        // `value.messages` (never both in the same entry).
        const statuses = value.statuses as Array<Record<string, unknown>> | undefined;
        if (statuses) {
          for (const status of statuses) {
            const inbound = this.normalizeStatus(status);
            if (inbound) results.push(inbound);
          }
        }
      } else if (change.field === 'message_template_status_update') {
        const value = change.value as Record<string, unknown>;
        const statuses = value.message_template_status_update as
          Array<Record<string, unknown>> | undefined;

        if (statuses) {
          for (const status of statuses) {
            const inbound = await this.normalizeTemplateStatus(status);
            if (inbound) results.push(inbound);
          }
        }
      }
    }

    return results;
  }

  /**
   * Normalize a single inbound WhatsApp message.
   */
  private async normalizeMessage(
    msg: Record<string, unknown>,
    channel?: ChannelRecord,
  ): Promise<NormalizedInbound | null> {
    const id = msg.id as string;
    const from = msg.from as string | undefined;
    const timestamp = msg.timestamp as string | number | undefined;
    const type = msg.type as string | undefined;

    if (!from || !timestamp || !type) return null;

    const ts =
      typeof timestamp === 'string'
        ? new Date(parseInt(timestamp) * 1000)
        : new Date((timestamp as number) * 1000);

    const inbound: NormalizedInbound = {
      type: 'message',
      contactId: from,
      messageId: id,
      timestamp: ts,
    };

    const typeObj = msg[type] as Record<string, unknown> | undefined;

    switch (type) {
      case 'text': {
        const text = (typeObj?.body as string) || '';
        inbound.messageType = 'text';
        inbound.messageText = text;
        break;
      }
      case 'image':
      case 'video':
      case 'audio':
      case 'document': {
        inbound.messageType = type as 'image' | 'video' | 'audio' | 'document';
        // Inbound media arrives as a Graph media id + mime type, not a usable URL (unlike outbound
        // `sendMedia`, which takes a link). Resolving it to a short-lived authenticated URL requires
        // an authenticated `GET /{media-id}` call; the returned `url` itself still requires the
        // bearer token to download, so we carry that as a header for the downloader (`jobs.ts`).
        const mediaId = typeObj?.id as string | undefined;
        const mimeType = (typeObj?.mime_type as string | undefined) || type;
        if (mediaId && channel) {
          try {
            const token = this.getToken(channel);
            const mediaResp = await this.config.graphClient.request<{
              url?: string;
              mime_type?: string;
              file_size?: number;
            }>({
              method: 'GET',
              path: `/${mediaId}`,
              accessToken: token,
            });
            if (mediaResp.data?.url) {
              inbound.attachments = [
                {
                  url: mediaResp.data.url,
                  type: mediaResp.data.mime_type || mimeType,
                  ...(mediaResp.data.file_size !== undefined
                    ? { size: mediaResp.data.file_size }
                    : {}),
                  headers: { Authorization: `Bearer ${token}` },
                },
              ];
            }
          } catch {
            // Media resolution is best-effort; the message itself is still delivered without
            // the attachment rather than dropping the whole inbound message.
          }
        }
        break;
      }
      case 'location': {
        inbound.messageType = 'location';
        const lat = typeObj?.latitude as number;
        const lon = typeObj?.longitude as number;
        inbound.messagePayload = { latitude: lat, longitude: lon };
        break;
      }
      case 'template': {
        inbound.messageType = 'template';
        if (typeObj) {
          inbound.messagePayload = typeObj;
        }
        break;
      }
      case 'interactive': {
        inbound.messageType = 'interactive';
        if (typeObj) {
          inbound.messagePayload = typeObj;
        }
        break;
      }
      case 'reaction': {
        inbound.messageType = 'reaction';
        const messageId = typeObj?.message_id as string | undefined;
        if (messageId) {
          inbound.replyToMessageId = messageId;
        }
        inbound.messagePayload = { emoji: typeObj?.emoji };
        break;
      }
      default: {
        inbound.messageType = 'unsupported';
        break;
      }
    }

    return inbound;
  }

  /**
   * Normalize a template status update (from message_template_status_update).
   */
  private async normalizeTemplateStatus(
    status: Record<string, unknown>,
  ): Promise<NormalizedInbound | null> {
    const event = status.event as string | undefined;
    const templateName = status.message_template_name as string | undefined;
    const templateStatus = status.message_template_status as string | undefined;
    const templateLanguage = status.message_template_language as string | undefined;

    if (!event || event !== 'TEMPLATE_STATUS_UPDATE' || !templateName) return null;

    const result: NormalizedInbound = {
      type: 'status',
      timestamp: new Date(),
      templateStatusName: templateName,
    };
    if (templateStatus) {
      result.templateStatusStatus = templateStatus;
    }
    if (templateLanguage) {
      result.templateStatusLanguage = templateLanguage;
    }
    return result;
  }

  /**
   * Normalize a delivery status update (from `value.statuses`) for an outbound message:
   * `sent`, `delivered`, `read` or `failed`. WhatsApp's raw status strings match
   * `NormalizedInbound.status` directly, no translation needed.
   */
  private normalizeStatus(status: Record<string, unknown>): NormalizedInbound | null {
    const messageId = status.id as string | undefined;
    const statusValue = status.status as string | undefined;
    if (!messageId || !statusValue) return null;
    if (
      statusValue !== 'sent' &&
      statusValue !== 'delivered' &&
      statusValue !== 'read' &&
      statusValue !== 'failed'
    ) {
      return null;
    }

    const timestampRaw = status.timestamp as string | undefined;
    const timestamp = timestampRaw ? new Date(Number(timestampRaw) * 1000) : new Date();
    const contactId = status.recipient_id as string | undefined;

    const result: NormalizedInbound = {
      type: 'status',
      messageId,
      status: statusValue,
      timestamp,
    };
    if (contactId) {
      result.contactId = contactId;
    }
    return result;
  }

  /**
   * List templates from the WABA.
   */
  async listTemplates(channel: ChannelRecord): Promise<WATemplate[]> {
    const token = this.getToken(channel);

    // Get the WABA ID from the channel's external_platform_id or by fetching phone number details
    const response = await this.config.graphClient.request<{
      data: Array<{
        name: string;
        language: string;
        status: string;
        category: string;
        parameters: Array<{ type: string; text: string }>;
      }>;
    }>({
      method: 'GET',
      path: `/${channel.externalId}/message_templates`,
      accessToken: token,
      query: { fields: 'name,language,status,category,parameters' },
    });

    if (response.error) {
      throw new ProviderError(
        `Failed to list templates: ${response.error.message}`,
        String(response.error.code),
        false,
      );
    }

    const templates: WATemplate[] = [];
    if (response.data?.data) {
      for (const tpl of response.data.data) {
        const statusStr = (tpl.status?.toLowerCase() || 'pending') as string;
        const validStatus = ['approved', 'rejected', 'pending', 'disabled', 'paused'].includes(
          statusStr,
        )
          ? (statusStr as 'approved' | 'rejected' | 'pending' | 'disabled' | 'paused')
          : 'pending';
        templates.push({
          name: tpl.name,
          languageCode: tpl.language || 'en',
          status: validStatus,
          category: tpl.category,
          parameterCount: tpl.parameters?.length ?? 0,
        });
      }
    }

    return templates;
  }

  /**
   * Map file MIME type to WhatsApp media type.
   */
  private mapMediaType(mimeType: string): string | null {
    if (mimeType.startsWith('image/')) return 'image';
    if (mimeType.startsWith('video/')) return 'video';
    if (mimeType.startsWith('audio/')) return 'audio';
    if (mimeType.includes('pdf') || mimeType.includes('word') || mimeType.includes('sheet'))
      return 'document';
    return null;
  }
}
