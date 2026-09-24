/**
 * Out-of-band OTP delivery for the `whatsapp` method (spec §9.4, §13.6).
 * Tries the calling tenant's own channel first (resolved per-request via `ctx.db`, never a
 * boot-time-fixed router — CLAUDE.md rule 2), then falls back to the platform sender when the
 * tenant setting `security.mfa_whatsapp_fallback_to_platform` (spec §9.4) allows it.
 * Delivery is synchronous (awaited by the caller, like the email OTP path) and uses the Meta
 * *authentication* template `otp_code` (spec §13.9 "MFA sender"), never the free-form send API.
 * Rate limited to 10 OTP codes per minute per tenant.
 */
import { and, eq } from 'drizzle-orm';
import type { Logger } from 'pino';

import type { MjolnirConfig } from '@mjolnir/config';
import type { KeyProvider } from '@mjolnir/crypto';
import type { DbRouter, RequestDb } from '@mjolnir/db';
import { channels } from '@mjolnir/db/schema/tenant';
import {
  MetaGraphClient,
  WhatsAppMessagingConnector,
  type ChannelRecord,
} from '@mjolnir/integrations';

import type { RequestContext } from './context.js';
import { safeFetch } from './safe-fetch.js';
import type { RateLimitStore } from '../stores/rate-limit-store.js';

export class MfaSenderNotConfiguredError extends Error {
  override readonly name = 'MfaSenderNotConfiguredError';
  constructor() {
    super('no MFA sender is configured');
  }
}

export class MfaSenderRateLimitError extends Error {
  override readonly name = 'MfaSenderRateLimitError';
  constructor() {
    super('MFA code delivery rate limit exceeded');
  }
}

export interface MfaSender {
  /** `true` when a sender exists at all (boot-time flag; the panel's pre-login list uses this). */
  readonly configured: boolean;
  /**
   * Takes the full request context (not just a tenant id) because resolving which channel to use
   * needs the calling tenant's own `db` and its `security.mfa_whatsapp_fallback_to_platform`
   * setting, both of which vary per request and cannot be fixed at boot (CLAUDE.md rule 2).
   */
  send(ctx: RequestContext, destination: string, code: string): Promise<void>;
  /**
   * Whether `send` would find a channel for this request's tenant, without sending or touching
   * the rate limit. A logged-in user must not be offered `whatsapp` as an enrolment method when
   * neither their own channel nor an allowed platform fallback exists (plan Stage 7 acceptance
   * criterion 5), not merely fail once they try.
   */
  isAvailableFor(ctx: RequestContext): Promise<boolean>;
}

export function notConfiguredMfaSender(): MfaSender {
  return {
    configured: false,
    async send() {
      throw new MfaSenderNotConfiguredError();
    },
    async isAvailableFor() {
      return false;
    },
  };
}

/** Meta *authentication* category template used for OTP delivery (spec §13.9). */
const OTP_TEMPLATE_NAME = 'otp_code';
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_PER_TENANT = 10;

/**
 * Real WhatsApp MFA sender: tries the calling tenant's own channel first, falls back to the
 * platform (system tenant) channel. The platform router is fixed at boot (it is the same `db`
 * regardless of tenancy mode or which tenant is making the request); the tenant router is never
 * fixed — it comes from `ctx.db` on every call.
 */
export class WhatsAppMfaSender implements MfaSender {
  readonly configured: boolean;
  private readonly graphClient: MetaGraphClient;

  constructor(
    private platformDb: DbRouter | null,
    private keys: KeyProvider,
    config: Pick<MjolnirConfig, 'META_APP_ID' | 'META_APP_SECRET'>,
    private rateLimit: RateLimitStore,
    private logger: Logger,
  ) {
    this.configured = platformDb !== null;
    this.graphClient = new MetaGraphClient({
      // Getters: the Meta app is a platform setting and may change while the process runs.
      get appId() {
        return config.META_APP_ID;
      },
      get appSecret() {
        return config.META_APP_SECRET;
      },
      version: '18.0',
      logger: this.logger,
      fetch: (url, init) => safeFetch(url, init),
    });
  }

  private async findMfaChannel(db: RequestDb): Promise<ChannelRecord | null> {
    const rows = await db.read
      .select()
      .from(channels)
      .where(
        and(
          eq(channels.mfaSender, true),
          eq(channels.type, 'whatsapp'),
          eq(channels.status, 'active'),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      externalId: row.externalId,
      type: row.type,
      accessTokenEnc: row.accessTokenEnc,
    };
  }

  /**
   * Tries the calling tenant's own channel first — skipped for the system tenant, whose "tenant"
   * and "platform" channels are the same row, so the platform lookup below already covers it —
   * then falls back to the platform channel when `security.mfa_whatsapp_fallback_to_platform`
   * allows it. Shared by `send` and `isAvailableFor` so the two never disagree.
   */
  private async resolveChannel(ctx: RequestContext): Promise<ChannelRecord | null> {
    let channel: ChannelRecord | null = null;
    if (!ctx.tenant.isSystem) {
      try {
        channel = await this.findMfaChannel(ctx.db);
      } catch (err) {
        this.logger.warn(
          { err: err instanceof Error ? err.message : String(err) },
          'Failed to find tenant MFA sender channel',
        );
      }
    }
    if (!channel && this.platformDb) {
      // spec §9.4: the platform channel may only be used for a non-system tenant when its own
      // `security.mfa_whatsapp_fallback_to_platform` setting allows it (default true).
      const fallbackAllowed =
        ctx.tenant.isSystem ||
        (await ctx.settings.get<boolean>('security.mfa_whatsapp_fallback_to_platform'));
      if (fallbackAllowed) {
        try {
          channel = await this.findMfaChannel(this.platformDb);
        } catch (err) {
          this.logger.warn(
            { err: err instanceof Error ? err.message : String(err) },
            'Failed to find platform MFA sender channel',
          );
        }
      }
    }
    return channel;
  }

  async isAvailableFor(ctx: RequestContext): Promise<boolean> {
    if (!this.configured) return false;
    return (await this.resolveChannel(ctx)) !== null;
  }

  async send(ctx: RequestContext, destination: string, code: string): Promise<void> {
    if (!this.configured) {
      throw new MfaSenderNotConfiguredError();
    }

    const tenantId = ctx.tenant.id;
    const limit = await this.rateLimit.hit(
      `mfa:whatsapp:${tenantId}`,
      RATE_LIMIT_WINDOW_MS,
      RATE_LIMIT_MAX_PER_TENANT,
    );
    if (!limit.allowed) {
      this.logger.warn({ tenantId }, 'WhatsApp MFA code delivery rate limit exceeded');
      throw new MfaSenderRateLimitError();
    }

    const channel = await this.resolveChannel(ctx);
    if (!channel) {
      throw new MfaSenderNotConfiguredError();
    }

    const connector = new WhatsAppMessagingConnector({
      graphClient: this.graphClient,
      keys: this.keys,
    });
    this.logger.debug(
      { channelId: channel.id, tenantId, locale: ctx.locale },
      'Sending MFA code via WhatsApp',
    );
    // `code` is the sole body parameter of the approved `otp_code` authentication template
    // (copy-code button); the template's own language defaults to `en_US` (spec §13.6), matching
    // the convention already used for outbound template sends in the messaging module.
    await connector.sendTemplate(channel, destination, { name: OTP_TEMPLATE_NAME }, [code]);
  }
}
