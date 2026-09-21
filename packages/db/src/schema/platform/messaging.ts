/**
 * Messaging integration tables (spec §7.6, §13.3–§13.4)
 *
 * - `channel_routes`: routes webhooks from provider asset IDs to tenant channels (platform DB)
 * - `webhook_events`: deduplicates webhook deliveries by provider event ID (platform DB)
 */

import { tenants } from './tenants.js';
import { t } from '../../dsl/index.js';

/**
 * Routes a provider's asset (phone number ID, page ID, IG account ID) to a tenant channel.
 * Used during webhook processing to look up which tenant owns the incoming message.
 */
export const channelRoutes = t.table(
  'channel_routes',
  {
    id: t.id(),
    tenantId: t
      .uuidRef('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** Provider asset external ID: phone number ID, page ID, IG account ID. */
    externalId: t.text('external_id', { length: 256 }).notNull(),
    /** Provider platform ID: WABA ID, business account ID, etc. */
    externalPlatformId: t.text('external_platform_id', { length: 256 }).notNull(),
    /** Tenant database UUID: the channel's ID in the tenant DB. */
    tenantChannelId: t.text('tenant_channel_id', { length: 36 }).notNull(),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [
    t.unique('channel_routes_external_id_uq').on(cols.externalId),
    t.index('channel_routes_tenant_idx').on(cols.tenantId),
    t.index('channel_routes_external_platform_idx').on(cols.externalPlatformId),
  ],
);

/**
 * Deduplicates webhook deliveries: marks an event as seen using provider event ID
 * or a hash of the entry. Webhooks are idempotent; a retry of the same event
 * within 24h is not processed twice.
 */
export const webhookEvents = t.table(
  'webhook_events',
  {
    id: t.id(),
    /** Provider (e.g., 'meta'). */
    provider: t.text('provider', { length: 32 }).notNull(),
    /** Provider event ID or hash of the entry if no ID is available. */
    externalEventId: t.text('external_event_id', { length: 256 }).notNull(),
    /** Tenant ID (for indexing; may be null for unknown routes). */
    tenantId: t.uuidRef('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [
    t.unique('webhook_events_provider_external_id_uq').on(cols.provider, cols.externalEventId),
    t.index('webhook_events_tenant_idx').on(cols.tenantId),
  ],
);
