/**
 * Core connector interfaces (spec §13.2)
 *
 * - `OAuthConnector`: authorization and asset listing/subscription
 * - `MessagingConnector`: send and receive messages, manage templates
 * - `PublishingConnector`: publish content (Stage 8)
 * - `WebhookVerifier`: verify inbound webhook signatures
 * - `ProviderError`: structured error with retryability
 * - `MediaPolicy`: asset validation (Stage 8 full implementation)
 * - `connectorRegistry`: factory to get a connector by provider, capability and channel type
 */

/**
 * An OAuth-capable provider (whatsapp, facebook, instagram) can authorize a tenant user
 * to connect their own asset. The authorization produces tokens that the API stores encrypted.
 */
export interface OAuthConnector {
  /**
   * Returns the URL a browser should redirect to for the user to authorize and select assets.
   * `state` is an opaque encrypted token that decodes to `{ tenantId, userId, nonce, exp }`.
   */
  authorizeUrl(state: string, opts: { redirectUri: string }): string;

  /**
   * Exchanges the authorization code for a long-lived token set (user token + system user token
   * for WABA). Called synchronously from the callback route after the user returns from OAuth.
   */
  exchangeCode(code: string, opts: { redirectUri: string }): Promise<TokenSet>;

  /**
   * Lists the user's assets (phone numbers for WhatsApp, pages for Facebook, accounts for Instagram).
   * Called after the user selects which to connect in the panel's channel picker.
   */
  listAssets(tokens: TokenSet): Promise<Asset[]>;

  /**
   * Subscribes to webhooks for a specific asset (the channel).
   * Called after a channel is created in the database.
   */
  subscribeWebhooks(asset: Asset, tokens: TokenSet): Promise<void>;

  /**
   * Revokes the user token and unsubscribes from webhooks.
   * Called when the user disconnects the channel.
   */
  revoke(asset: Asset): Promise<void>;
}

/**
 * Represents an asset (phone number, page, account) that can be connected.
 * `externalId` and `externalPlatformId` are used to route webhooks and manage the channel.
 */
export interface Asset {
  externalId: string; // Phone number ID (WhatsApp), Page ID (FB), IGSID (Instagram)
  externalPlatformId: string; // WABA ID (WhatsApp), business account ID, or same as externalId
  name: string;
  type: 'whatsapp' | 'facebook' | 'instagram';
  picture?: string;
}

/**
 * Tokens returned from OAuth exchange. The user token is typically short-lived (Facebook)
 * or long-lived (WhatsApp system user). The system stores these encrypted with AAD
 * `channels|access_token_enc|<channelId>`.
 */
export interface TokenSet {
  accessToken: string;
  expiresIn?: number;
  tokenType?: string;
  systemUserAccessToken?: string; // WhatsApp system user token
  systemUserTokenExpiry?: number;
}

/**
 * Sending result with optional idempotency key for deduplication.
 */
export interface SendResult {
  externalId: string;
  timestamp: Date;
}

/**
 * A normalized inbound message, contact or status update parsed from a provider webhook.
 * `parseInbound` on the `MessagingConnector` converts provider-specific payloads into this form.
 */
export interface NormalizedInbound {
  type: 'message' | 'contact' | 'status';
  contactId?: string; // The provider's contact identifier (phone, PSID, IGSID)
  contactName?: string;
  contactPicture?: string;
  messageId?: string;
  messageType?:
    | 'text'
    | 'image'
    | 'video'
    | 'audio'
    | 'document'
    | 'sticker'
    | 'location'
    | 'template'
    | 'interactive'
    | 'reaction'
    | 'unsupported';
  messageText?: string;
  messagePayload?: Record<string, unknown>;
  attachments?: Array<{
    url: string;
    type: string;
    size?: number;
    headers?: Record<string, string>;
  }>;
  timestamp: Date;
  replyToMessageId?: string; // Thread the message to a previous one
  status?: 'sent' | 'delivered' | 'read' | 'failed';
  templateStatusName?: string;
  templateStatusStatus?: string;
  templateStatusLanguage?: string;
}

/**
 * A messaging provider can send and receive messages, and manage templates.
 */
export interface MessagingConnector {
  /**
   * Send a text message synchronously within the provider's window/rate limits.
   * Returns the external message id for tracking delivery status.
   * Throws `ProviderError` for 4xx/5xx/rate limit issues.
   */
  sendText(channel: ChannelRecord, to: string, text: string, opts?: SendOpts): Promise<SendResult>;

  /**
   * Send media (image, video, document, audio) within the window.
   * The URL must be public or signed; the provider fetches it.
   */
  sendMedia(
    channel: ChannelRecord,
    to: string,
    media: { type: string; url: string },
    opts?: SendOpts,
  ): Promise<SendResult>;

  /**
   * Send a pre-approved template (WhatsApp) or generic template, with parameters.
   * Parameter count must match the template's `parameter_count` before calling this.
   */
  sendTemplate(
    channel: ChannelRecord,
    to: string,
    template: TemplateRef,
    parameters: string[],
    opts?: SendOpts,
  ): Promise<SendResult>;

  /** Mark a message as read on the remote platform (WhatsApp, etc). */
  markRead(channel: ChannelRecord, messageId: string): Promise<void>;

  /**
   * Parse a webhook entry into one or more normalized inbounds. `channel` is passed when the
   * caller has it (the `webhooks.meta` job always does); WhatsApp needs it to resolve inbound
   * media ids to a short-lived authenticated URL through the Graph API.
   * The parser handles unsupported message types gracefully (returns `type: 'unsupported'`).
   */
  parseInbound(
    entry: Record<string, unknown>,
    channel?: ChannelRecord,
  ): Promise<NormalizedInbound[]>;

  /**
   * List templates from the provider (WhatsApp WABA, etc).
   * Called by a sync route.
   */
  listTemplates?(channel: ChannelRecord): Promise<WATemplate[]>;
}

/**
 * Options for sending messages (idempotency key, etc).
 */
export interface SendOpts {
  idempotencyKey?: string;
}

/**
 * A template reference for sending with parameters.
 */
export interface TemplateRef {
  name: string;
  languageCode?: string;
  parameterCount?: number;
}

/**
 * A WhatsApp template (synced from the WABA).
 */
export interface WATemplate {
  name: string;
  languageCode: string;
  status: 'approved' | 'rejected' | 'pending' | 'disabled' | 'paused';
  category?: string;
  parameterCount?: number;
}

/**
 * A channel record as stored in the database (minimal needed for sending).
 */
export interface ChannelRecord {
  id: string;
  externalId: string;
  type: 'whatsapp' | 'facebook' | 'instagram';
  accessTokenEnc: string; // Encrypted token; decryption happens in the connector
}

/**
 * Publishing (Stage 8): a provider can publish content to Pages, Instagram, etc.
 * Skeleton here; full implementation in Stage 8.
 */
export interface PublishingConnector {
  publish(channel: ChannelRecord, post: Record<string, unknown>): Promise<PublishResult>;
  delete(channel: ChannelRecord, externalId: string): Promise<void>;
  insights?(channel: ChannelRecord, externalId: string): Promise<Insights>;
}

export interface PublishResult {
  externalId: string;
  url?: string;
}

export interface Insights {
  impressions?: number;
  reach?: number;
  engagement?: number;
  likes?: number;
  comments?: number;
  saves?: number;
}

/**
 * Verifies inbound webhook signatures and challenge strings.
 */
export interface WebhookVerifier {
  /**
   * Verifies and returns the challenge string from a `GET /webhooks/meta?hub.challenge=...`.
   * Returns `null` if verification fails.
   */
  verifyChallenge(query: Record<string, string | string[] | undefined>): string | null;

  /**
   * Verifies the `X-Hub-Signature-256` header against the raw body.
   * Returns `true` if valid, `false` otherwise.
   */
  verifySignature(rawBody: Buffer | string, signatureHeader: string): boolean;
}

/**
 * A provider error with optional retryability. 4xx errors are typically final;
 * 429/5xx errors are retryable.
 */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly code: string | number,
    readonly retryable: boolean = false,
    readonly statusCode?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

/**
 * The publishing surface a media asset is validated against; limits differ per surface
 * (spec §13.7 "MediaPolicy per target type").
 */
export type PublishingTargetType =
  'facebook_feed' | 'instagram_feed' | 'instagram_carousel_item' | 'instagram_reel';

/** Media metadata as probed by the caller (apps/api, from the stored file); no network access here. */
export interface MediaAsset {
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
  durationMs?: number;
}

/**
 * A single policy violation, as a catalog key + interpolation params rather than pre-localized
 * text: this package cannot import `apps/api`'s `t()` (a package boundary, same reason
 * `GraphFetch` is injected instead of importing `safeFetch`), so the caller resolves
 * `t(ctx.locale, 'validation', "media.${code}", params)` against `packages/i18n` (CLAUDE.md rule 9).
 */
export interface MediaPolicyViolation {
  code: string;
  params?: Record<string, string | number>;
}

/** Thrown by `MediaPolicy.validate`; carries every violation found, not just the first. */
export class MediaPolicyError extends Error {
  constructor(readonly violations: MediaPolicyViolation[]) {
    super(`Media policy violation: ${violations.map((v) => v.code).join(', ')}`);
    this.name = 'MediaPolicyError';
  }
}

/**
 * Policies for media uploads and attachments. Validates format, size, dimensions/aspect ratio
 * and duration for a given publishing target type (spec §13.7).
 */
export interface MediaPolicy {
  /** Returns every violation found; an empty array means the asset is acceptable for `targetType`. */
  validate(targetType: PublishingTargetType, asset: MediaAsset): MediaPolicyViolation[];
}

/**
 * Connector registry: get a connector by provider, capability and channel type.
 */
export interface ConnectorRegistry {
  get<T extends 'oauth' | 'messaging' | 'publishing'>(
    provider: string,
    capability: T,
    type: string,
  ): T extends 'oauth'
    ? OAuthConnector
    : T extends 'messaging'
      ? MessagingConnector
      : T extends 'publishing'
        ? PublishingConnector
        : never;
}

/**
 * In-memory registry implementation.
 */
export class DefaultConnectorRegistry implements ConnectorRegistry {
  private connectors: Map<string, Map<string, Map<string, unknown>>> = new Map();

  register(provider: string, capability: string, type: string, connector: unknown): void {
    if (!this.connectors.has(provider)) {
      this.connectors.set(provider, new Map());
    }
    const capMap = this.connectors.get(provider);
    if (capMap === undefined) return; // Defensive check, should never happen after set() above
    if (!capMap.has(capability)) {
      capMap.set(capability, new Map());
    }
    const typeMap = capMap.get(capability);
    if (typeMap !== undefined) {
      typeMap.set(type, connector);
    }
  }

  get<T extends 'oauth' | 'messaging' | 'publishing'>(
    provider: string,
    capability: T,
    type: string,
  ): T extends 'oauth'
    ? OAuthConnector
    : T extends 'messaging'
      ? MessagingConnector
      : T extends 'publishing'
        ? PublishingConnector
        : never {
    const connector = this.connectors.get(provider)?.get(capability)?.get(type);
    if (!connector) {
      throw new Error(`No connector found for ${provider}/${capability}/${type}`);
    }
    // The connector type is determined by capability at registration time.
    // This cast is safe because we validate the connector exists before returning.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return connector as any;
  }
}

export const connectorRegistry = new DefaultConnectorRegistry();
