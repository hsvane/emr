/**
 * Channels data access (spec §7.5, §7.6).
 *
 * `channels` lives in the tenant database; `channelRoutes` and `webhookEvents` live in the
 * platform (system) database and route/deduplicate inbound webhooks (spec §13.3-§13.4). Both are
 * addressed through a plain `Db`, so the caller decides which database (tenant or system) and
 * which of `read`/`write`/`primary` to pass in (CLAUDE.md rule 4).
 */

import { eq, ne, and, desc, isNotNull } from 'drizzle-orm';

import type { Db } from '@mjolnir/db';
import { newId } from '@mjolnir/db';
import { channelRoutes, webhookEvents } from '@mjolnir/db/schema/platform';
import { channels } from '@mjolnir/db/schema/tenant';

export type ChannelRow = typeof channels.$inferSelect;
export type ChannelRouteRow = typeof channelRoutes.$inferSelect;

/**
 * Get a channel by external ID (e.g., phone number for WhatsApp).
 * Tenant scoping is implicit: each tenant has its own database.
 */
export async function getChannelByExternalId(
  db: Db,
  externalId: string,
): Promise<ChannelRow | null> {
  const [row] = await db
    .select()
    .from(channels)
    .where(eq(channels.externalId, externalId))
    .limit(1);
  return row ?? null;
}

/**
 * Get a channel by ID.
 * Tenant scoping is implicit: each tenant has its own database.
 */
export async function getChannelById(db: Db, id: string): Promise<ChannelRow | null> {
  const [row] = await db.select().from(channels).where(eq(channels.id, id)).limit(1);
  return row ?? null;
}

/**
 * List all active channels.
 * Tenant scoping is implicit: each tenant has its own database.
 */
export async function findActiveChannelsByTenant(db: Db): Promise<ChannelRow[]> {
  return db
    .select()
    .from(channels)
    .where(ne(channels.status, 'disabled'))
    .orderBy(desc(channels.createdAt));
}

/**
 * Every channel with a stored access token, regardless of status. Used only by key rotation
 * (§14.4) — `findActiveChannelsByTenant` excludes `disabled`/`needs_reauth` channels, which still
 * hold a token that needs rotating.
 */
export async function listChannelsWithToken(db: Db): Promise<ChannelRow[]> {
  return db.select().from(channels).where(isNotNull(channels.accessTokenEnc));
}

/**
 * Create a new channel.
 */
export async function insertChannel(db: Db, row: ChannelRow): Promise<ChannelRow> {
  await db.insert(channels).values(row);
  return row;
}

/**
 * Update channel status (active, needs_reauth, disabled).
 */
export async function updateChannelStatus(
  db: Db,
  channelId: string,
  status: 'active' | 'needs_reauth' | 'disabled',
): Promise<void> {
  await db
    .update(channels)
    .set({ status, updatedAt: new Date() })
    .where(eq(channels.id, channelId));
}

/**
 * Update channel access token (encrypted).
 */
export async function updateChannelAccessToken(
  db: Db,
  channelId: string,
  accessTokenEnc: string,
): Promise<void> {
  await db
    .update(channels)
    .set({ accessTokenEnc, status: 'active', updatedAt: new Date() })
    .where(eq(channels.id, channelId));
}

/**
 * Re-encrypts a channel's access token without touching `status` (§14.4). Unlike
 * `updateChannelAccessToken`, which forces `status: 'active'` on a real re-auth, this must not
 * reactivate a `needs_reauth`/`disabled` channel just because its ciphertext moved to a new key.
 */
export async function rotateChannelAccessToken(
  db: Db,
  channelId: string,
  accessTokenEnc: string,
): Promise<void> {
  await db
    .update(channels)
    .set({ accessTokenEnc, updatedAt: new Date() })
    .where(eq(channels.id, channelId));
}

/**
 * Update channel MFA sender flag.
 */
export async function updateChannelMfaSender(
  db: Db,
  channelId: string,
  mfaSender: boolean,
): Promise<void> {
  await db
    .update(channels)
    .set({ mfaSender, updatedAt: new Date() })
    .where(eq(channels.id, channelId));
}

/**
 * Update channel display name.
 */
export async function updateChannelName(db: Db, channelId: string, name: string): Promise<void> {
  await db.update(channels).set({ name, updatedAt: new Date() }).where(eq(channels.id, channelId));
}

/**
 * Delete a channel (soft delete by disabling).
 */
export async function deleteChannelById(db: Db, channelId: string): Promise<void> {
  await db
    .update(channels)
    .set({ status: 'disabled', updatedAt: new Date() })
    .where(eq(channels.id, channelId));
}

// --- channel routes (platform DB, spec §13.3) ------------------------------------------------

/**
 * Look up which tenant/channel owns a provider asset (phone number ID, page ID, IG account ID).
 * Used by the public webhook route to resolve `entry.id` to a tenant without trusting the client.
 */
export async function getChannelRouteByExternalId(
  db: Db,
  externalId: string,
): Promise<ChannelRouteRow | null> {
  const [row] = await db
    .select()
    .from(channelRoutes)
    .where(eq(channelRoutes.externalId, externalId))
    .limit(1);
  return row ?? null;
}

/**
 * Create or refresh the route from a provider asset to a tenant channel. Called when a channel
 * is created (`selectAssets`) so inbound webhooks for that asset can be routed. No Postgres-only
 * upsert is used (CLAUDE.md rule 5): a select-then-write, acceptable here because a channel's
 * `externalId` is only (re)created by the tenant that owns it.
 */
export async function upsertChannelRoute(
  db: Db,
  row: {
    tenantId: string;
    externalId: string;
    externalPlatformId: string;
    tenantChannelId: string;
  },
): Promise<void> {
  const existing = await getChannelRouteByExternalId(db, row.externalId);
  if (existing) {
    await db
      .update(channelRoutes)
      .set({
        tenantId: row.tenantId,
        externalPlatformId: row.externalPlatformId,
        tenantChannelId: row.tenantChannelId,
      })
      .where(eq(channelRoutes.externalId, row.externalId));
    return;
  }
  await db.insert(channelRoutes).values({
    id: newId(),
    tenantId: row.tenantId,
    externalId: row.externalId,
    externalPlatformId: row.externalPlatformId,
    tenantChannelId: row.tenantChannelId,
    createdAt: new Date(),
  });
}

/**
 * Remove the route for a disconnected/deauthorized channel so webhooks stop being routed to it.
 */
export async function deleteChannelRouteByTenantChannelId(
  db: Db,
  tenantChannelId: string,
): Promise<void> {
  await db.delete(channelRoutes).where(eq(channelRoutes.tenantChannelId, tenantChannelId));
}

// --- webhook events (platform DB, spec §13.4) ------------------------------------------------

/**
 * Whether this provider event was already processed. Best-effort dedup (select-before-insert);
 * a narrow race window is acceptable for webhook delivery, which providers already retry.
 */
export async function webhookEventExists(
  db: Db,
  provider: string,
  externalEventId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: webhookEvents.id })
    .from(webhookEvents)
    .where(
      and(eq(webhookEvents.provider, provider), eq(webhookEvents.externalEventId, externalEventId)),
    )
    .limit(1);
  return row !== undefined;
}

/** Record a provider event as seen. */
export async function insertWebhookEvent(
  db: Db,
  row: { provider: string; externalEventId: string; tenantId: string | null },
): Promise<void> {
  await db.insert(webhookEvents).values({
    id: newId(),
    provider: row.provider,
    externalEventId: row.externalEventId,
    tenantId: row.tenantId,
    createdAt: new Date(),
  });
}
