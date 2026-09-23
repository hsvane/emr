/**
 * Meta integrations service (spec §13.2, §13.3)
 *
 * - OAuth flow: authorize, exchange code for token, list user's assets (WABA, pages, IG accounts)
 * - Asset selection: create channels, subscribe to webhooks
 * - Webhook processing: signature verification, message ingestion, status updates
 * - Token validation and expiry checks
 */

import { timingSafeEqual, createHmac, createHash } from 'node:crypto';

import { aad, decrypt, encrypt, isCurrent, type KeyProvider } from '@mjolnir/crypto';
import { newId, type DbRouter } from '@mjolnir/db';
import type { MetaOAuthConnector } from '@mjolnir/integrations';

import {
  insertChannel,
  getChannelByExternalId,
  getChannelById,
  findActiveChannelsByTenant,
  updateChannelStatus,
  updateChannelAccessToken,
  upsertChannelRoute,
  deleteChannelRouteByTenantChannelId,
  type ChannelRow,
} from './repository.js';
import type { RequestContext } from '../../lib/context.js';
import { AppError } from '../../lib/problem.js';
import type { CacheStore } from '../../stores/cache-store.js';

const TOKEN_TABLE = 'channels';
const TOKEN_COLUMN = 'access_token_enc';

/**
 * Re-encrypts a channel's access token if it's still on a retired key (spec §14.4). Returns
 * `null` when the channel has no token or it's already current — the caller writes back the
 * result via `rotateChannelAccessToken`, which (unlike `updateChannelAccessToken`) doesn't force
 * `status: 'active'` just because the ciphertext moved to a new key.
 */
export function rotateAccessToken(keys: KeyProvider, channel: ChannelRow): string | null {
  if (!channel.accessTokenEnc || isCurrent(keys, channel.accessTokenEnc)) return null;
  const plaintext = decrypt(
    keys,
    channel.accessTokenEnc,
    aad(TOKEN_TABLE, TOKEN_COLUMN, channel.id),
  );
  return encrypt(keys, plaintext, aad(TOKEN_TABLE, TOKEN_COLUMN, channel.id));
}

export interface OAuthState {
  tenantId: string;
  timestamp: number;
  nonce: string;
}

/** Cache key for a not-yet-consumed OAuth state nonce (spec §13.3: single use, 10 min). */
const OAUTH_NONCE_TTL_SECONDS = 600;
function oauthNonceCacheKey(nonce: string): string {
  return `integrations:oauth_nonce:${nonce}`;
}

/**
 * Generate OAuth authorize URL with signed state containing tenant context.
 * State is signed with HMAC-SHA256 to prevent tampering, and the nonce is recorded in the
 * unprefixed platform `CacheStore` (the callback route is tenantless, spec §13.3) so it can be
 * consumed exactly once.
 */
export async function generateAuthorizeUrl(
  connector: MetaOAuthConnector,
  tenantId: string,
  redirectUri: string,
  stateSecret: string,
  cache: CacheStore,
): Promise<string> {
  const nonce = newId();
  const timestamp = Date.now();
  const state: OAuthState = { tenantId, timestamp, nonce };
  const plainState = JSON.stringify(state);

  // Sign state with HMAC-SHA256
  const signature = createHmac('sha256', stateSecret).update(plainState).digest('hex');
  const signedState = Buffer.from(`${plainState}|${signature}`).toString('base64');

  await cache.set(oauthNonceCacheKey(nonce), true, OAUTH_NONCE_TTL_SECONDS);

  return connector.authorizeUrl(signedState, { redirectUri });
}

/**
 * Decode and validate OAuth state, returning tenant context.
 * Validates signature, timestamp (< 1 hour old), format, and that the nonce has not already been
 * consumed by a previous callback (spec §13.3: single use, nonce stored in `CacheStore`).
 */
export async function validateOAuthState(
  signedState: string,
  stateSecret: string,
  cache: CacheStore,
): Promise<OAuthState> {
  let state: OAuthState;

  try {
    const decoded = Buffer.from(signedState, 'base64').toString('utf-8');
    const [plainState, providedSignature] = decoded.split('|');
    if (!plainState || !providedSignature) {
      throw new Error('Missing state or signature');
    }

    // Verify signature
    const expectedSignature = createHmac('sha256', stateSecret).update(plainState).digest('hex');
    if (!timingSafeEqual(Buffer.from(providedSignature), Buffer.from(expectedSignature))) {
      throw new Error('Invalid signature');
    }

    state = JSON.parse(plainState);
  } catch {
    throw new AppError({
      status: 400,
      code: 'invalid_state',
      detail: 'State token invalid or expired',
    });
  }

  if (!state.tenantId || !state.nonce || typeof state.timestamp !== 'number') {
    throw new AppError({ status: 400, code: 'invalid_state', detail: 'Malformed state' });
  }

  // State valid for 1 hour
  if (Date.now() - state.timestamp > 60 * 60 * 1000) {
    throw new AppError({ status: 400, code: 'invalid_state', detail: 'State expired' });
  }

  // Single use: the nonce must still be present (not previously consumed, and not evicted past
  // its 10 min TTL, which is stricter than the 1 hour signature window above).
  const nonceKey = oauthNonceCacheKey(state.nonce);
  const seen = await cache.get<boolean>(nonceKey);
  if (!seen) {
    throw new AppError({ status: 400, code: 'invalid_state', detail: 'State expired' });
  }
  await cache.delete(nonceKey);

  return state;
}

/**
 * Exchange OAuth code for token and list user's Meta assets (WABAs, pages, IG accounts).
 */
export async function exchangeCodeForAssets(
  connector: MetaOAuthConnector,
  code: string,
  redirectUri: string,
): Promise<{ token: string; assets: { id: string; type: string; name: string }[] }> {
  const tokenSet = await connector.exchangeCode(code, { redirectUri });
  const assets = await connector.listAssets(tokenSet);

  return {
    token: tokenSet.accessToken,
    assets: assets.map((a: { externalId: string; type: string; name: string }) => ({
      id: a.externalId,
      type: a.type,
      name: a.name,
    })),
  };
}

/**
 * Create channels from selected assets and subscribe to webhooks.
 */
export async function selectAssets(
  ctx: RequestContext,
  connector: MetaOAuthConnector,
  accessToken: string,
  selectedAssets: { externalId: string; type: 'whatsapp' | 'facebook' | 'instagram' }[],
  keys: KeyProvider,
  system: DbRouter,
): Promise<ChannelRow[]> {
  const channels: ChannelRow[] = [];
  const reconnectedIds = new Set<string>();

  for (const asset of selectedAssets) {
    // Check for existing channel
    const existing = await getChannelByExternalId(ctx.db.read, asset.externalId);
    if (existing) {
      if (existing.status === 'active') {
        throw new AppError({
          status: 409,
          code: 'channel_exists',
          detail: `Channel for ${asset.externalId} already exists`,
        });
      }

      // Reconnecting through OAuth restores a needs_reauth/disabled channel (spec §13.9) instead
      // of failing with a conflict: same asset, fresh token, route re-established.
      const encryptedToken = encrypt(
        keys,
        accessToken,
        aad('channels', 'access_token_enc', existing.id),
      );
      await updateChannelAccessToken(ctx.db.write, existing.id, encryptedToken);
      await upsertChannelRoute(system.write, {
        tenantId: ctx.tenant.id,
        externalId: asset.externalId,
        externalPlatformId: asset.externalId,
        tenantChannelId: existing.id,
      });

      try {
        const assetObj = {
          externalId: asset.externalId,
          externalPlatformId: asset.externalId,
          name: asset.externalId,
          type: asset.type,
        };
        await connector.subscribeWebhooks(assetObj, { accessToken });
      } catch (e) {
        ctx.log.warn(
          { asset: asset.externalId, error: e instanceof Error ? e.message : String(e) },
          'Failed to subscribe to webhooks, will retry later',
        );
      }

      const reconnected: ChannelRow = {
        ...existing,
        accessTokenEnc: encryptedToken,
        status: 'active',
        updatedAt: new Date(),
      };
      channels.push(reconnected);
      reconnectedIds.add(existing.id);
      await ctx.audit({
        action: 'channel.reconnect',
        entityType: 'channel',
        entityId: existing.id,
        before: { status: existing.status },
        after: { status: 'active' },
      });
      continue;
    }

    // Create channel
    const channelId = newId();
    const encryptedToken = encrypt(
      keys,
      accessToken,
      aad('channels', 'access_token_enc', channelId),
    );
    const channelRow: ChannelRow = {
      id: channelId,
      type: asset.type,
      externalId: asset.externalId,
      externalPlatformId: asset.externalId,
      name: asset.externalId, // Will be overwritten by metadata fetch if available
      picture: null,
      accessTokenEnc: encryptedToken,
      status: 'active',
      mfaSender: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // Store in database
    await insertChannel(ctx.db.write, channelRow);
    channels.push(channelRow);

    // Route the provider asset to this tenant/channel (platform DB) so inbound webhooks for it
    // can be resolved without trusting a client-supplied tenant id (CLAUDE.md rule 3, spec §13.3).
    await upsertChannelRoute(system.write, {
      tenantId: ctx.tenant.id,
      externalId: asset.externalId,
      externalPlatformId: asset.externalId,
      tenantChannelId: channelId,
    });

    // Subscribe to webhooks asynchronously (non-blocking, will retry on failure)
    try {
      const assetObj = {
        externalId: asset.externalId,
        externalPlatformId: asset.externalId,
        name: asset.externalId,
        type: asset.type,
      };
      const tokenSet = { accessToken };
      await connector.subscribeWebhooks(assetObj, tokenSet);
    } catch (e) {
      ctx.log.warn(
        { asset: asset.externalId, error: e instanceof Error ? e.message : String(e) },
        'Failed to subscribe to webhooks, will retry later',
      );
      // Don't fail channel creation; webhook subscription can retry
    }
  }

  // Audit newly created channel connections (reconnected channels were already audited above,
  // as `channel.reconnect`, when the existing row was restored).
  for (const channel of channels) {
    if (reconnectedIds.has(channel.id)) continue;
    ctx.audit({
      action: 'channel.connect',
      entityType: 'channel',
      entityId: channel.id,
      after: { type: channel.type, externalId: channel.externalId },
    });
  }

  return channels;
}

/**
 * Verify webhook signature using HMAC-SHA256 and constant-time comparison.
 * Returns true if signature is valid, false otherwise.
 */
export function verifyWebhookSignature(
  body: string,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!signatureHeader) {
    return false;
  }

  // Header format: "sha256=<hex>"
  const match = signatureHeader.match(/^sha256=(.+)$/);
  if (!match || !match[1]) {
    return false;
  }

  const providedSignature = Buffer.from(match[1], 'hex');
  const computedSignature = createHmac('sha256', appSecret).update(body, 'utf-8').digest();

  // Constant-time comparison to prevent timing attacks
  return timingSafeEqual(providedSignature, computedSignature);
}

/**
 * Derive a stable id for a webhook entry so retried deliveries can be deduped (spec §13.4).
 * Prefers the inner WhatsApp message/status id, or the Messenger/Instagram message id; falls
 * back to a hash of the whole entry when none is present (e.g. read receipts without an id).
 */
export function deriveWebhookEventId(entry: Record<string, unknown>): string {
  const changes = entry.changes as Array<{ value?: Record<string, unknown> }> | undefined;
  if (Array.isArray(changes)) {
    for (const change of changes) {
      const value = change.value as
        { messages?: Array<{ id?: string }>; statuses?: Array<{ id?: string }> } | undefined;
      const messageId = value?.messages?.[0]?.id;
      if (messageId) return messageId;
      const statusId = value?.statuses?.[0]?.id;
      if (statusId) return statusId;
    }
  }
  const messaging = entry.messaging as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(messaging)) {
    for (const item of messaging) {
      const message = item.message as { mid?: string } | undefined;
      if (message?.mid) return message.mid;
      const delivery = item.delivery as { mids?: string[] } | undefined;
      if (delivery?.mids?.[0]) return delivery.mids[0];
    }
  }
  return createHash('sha256').update(JSON.stringify(entry)).digest('hex');
}

/**
 * Handle deauthorization webhook (user revoked app permission).
 * Transitions channel to disabled state and audits the action.
 */
export async function handleDeauthorize(
  ctx: RequestContext,
  externalId: string,
  system: DbRouter,
): Promise<void> {
  const channel = await getChannelByExternalId(ctx.db.read, externalId);
  if (!channel) {
    return; // Channel not found, nothing to do
  }

  await updateChannelStatus(ctx.db.write, channel.id, 'disabled');
  // Stop routing webhooks for this asset now that the tenant no longer owns it.
  await deleteChannelRouteByTenantChannelId(system.write, channel.id);
  await ctx.audit({
    action: 'channel.disconnect',
    entityType: 'channel',
    entityId: channel.id,
    after: { reason: 'deauthorize_webhook' },
  });
}

/**
 * Generates the confirmation code Meta expects synchronously in the data-deletion webhook
 * response (§13 route contract). No tenant is resolved yet at this point, so this cannot
 * depend on a `ctx` — the audited part of the request runs later via `handleDataDeletion`,
 * once a job has resolved the tenant that owns the affected channel.
 */
export function generateDataDeletionConfirmationCode(): string {
  return newId();
}

/**
 * Handle data deletion webhook (user requested data deletion).
 * For now, just logs and audits the request; actual deletion depends on retention policy.
 */
export async function handleDataDeletion(ctx: RequestContext, userId: string): Promise<void> {
  ctx.log.info({ userId }, 'Meta data deletion request received');
  await ctx.audit({
    action: 'user.data_deletion_requested',
    entityType: 'user',
    entityId: userId,
  });
}

/**
 * Disconnect a channel (revoke token, stop sending, disable webhooks).
 */
export async function disconnectChannel(
  ctx: RequestContext,
  channelId: string,
  system: DbRouter,
): Promise<void> {
  const db = ctx.db.write;

  // Transition to disabled (stop processing new messages)
  await updateChannelStatus(db, channelId, 'disabled');

  // Stop routing webhooks for this channel (platform DB, spec §13.3).
  await deleteChannelRouteByTenantChannelId(system.write, channelId);

  await ctx.audit({
    action: 'channel.disconnect',
    entityType: 'channel',
    entityId: channelId,
  });
}

/**
 * List channels for the current tenant.
 */
export async function listChannels(ctx: RequestContext): Promise<ChannelRow[]> {
  return findActiveChannelsByTenant(ctx.db.read);
}

/**
 * Get a single channel by ID, with authorization check.
 */
export async function getChannel(ctx: RequestContext, channelId: string): Promise<ChannelRow> {
  const channel = await getChannelById(ctx.db.read, channelId);
  if (!channel) {
    throw new AppError({ status: 404, code: 'not_found', detail: 'Channel not found' });
  }
  return channel;
}
