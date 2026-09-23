/**
 * Instagram publishing connector (spec §13.7)
 *
 * Follows Meta's Content Publishing API container flow: create one media container per item
 * (an extra parent container for carousels), poll until Meta finishes processing it, then
 * publish. `messenger.ts`'s sibling `instagram.ts` only covers DMs; publishing is separate
 * because the container/poll/publish lifecycle has nothing in common with sending a message.
 */

import { aad, decrypt, type KeyProvider } from '@mjolnir/crypto';

import type { MetaGraphClient } from './graph.js';
import type { ChannelRecord, Insights, PublishingConnector, PublishResult } from '../core/index.js';
import { ProviderError } from '../core/index.js';

export interface InstagramPublishingConnectorConfig {
  graphClient: MetaGraphClient;
  /** Decrypts `channel.accessTokenEnc` (AAD `channels|access_token_enc|<channelId>`, spec §14.4). */
  keys: KeyProvider;
  /** Overridable for tests; defaults documented at the constants below. */
  pollIntervalMs?: number;
  pollTimeoutMs?: number;
}

/** A single media attachment, referencing a temporary public media URL (spec §13.7). */
export interface InstagramPublishMedia {
  type: 'image' | 'video';
  url: string;
}

/**
 * The post payload this connector expects, read out of `PublishingConnector.publish`'s untyped
 * `Record<string, unknown>`. One item publishes as an image/video (or Reel, if `reel` is set);
 * 2-10 items publish as a carousel.
 */
export interface InstagramPublishPost {
  message?: string;
  media?: InstagramPublishMedia[];
  reel?: boolean;
}

const DEFAULT_POLL_INTERVAL_MS = 2_000;
const DEFAULT_POLL_TIMEOUT_MS = 120_000; // 2 min: containers usually finish within seconds; video/Reels can take longer.

function throwOnError(response: { error?: { message: string; type: string; code: number } }): void {
  if (!response.error) return;
  const code = response.error.code || response.error.type;
  const retryable = code === 429 || (code as number) >= 500;
  throw new ProviderError(response.error.message, String(code), retryable);
}

export class InstagramPublishingConnector implements PublishingConnector {
  private config: InstagramPublishingConnectorConfig;

  constructor(config: InstagramPublishingConnectorConfig) {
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

  async publish(channel: ChannelRecord, rawPost: Record<string, unknown>): Promise<PublishResult> {
    const post = rawPost as unknown as InstagramPublishPost;
    const token = this.getToken(channel);
    const media = post.media ?? [];

    if (media.length === 0) {
      throw new ProviderError(
        'Instagram posts require at least one media item',
        'invalid_payload',
        false,
      );
    }
    if (media.length > 10) {
      throw new ProviderError(
        'Instagram carousels support at most 10 items',
        'too_many_items',
        false,
      );
    }

    if (media.length === 1) {
      const item = media[0];
      if (!item) throw new ProviderError('Missing media entry', 'invalid_payload', false);
      const opts: { caption?: string; reel?: boolean } = { reel: post.reel === true };
      if (post.message !== undefined) opts.caption = post.message;
      const containerId = await this.createContainer(channel, token, item, opts);
      await this.waitUntilFinished(token, containerId);
      return this.publishContainer(channel, token, containerId);
    }

    const childIds: string[] = [];
    for (const item of media) {
      const childId = await this.createContainer(channel, token, item, { isCarouselItem: true });
      await this.waitUntilFinished(token, childId);
      childIds.push(childId);
    }
    const containerId = await this.createCarouselContainer(channel, token, childIds, post.message);
    await this.waitUntilFinished(token, containerId);
    return this.publishContainer(channel, token, containerId);
  }

  private async createContainer(
    channel: ChannelRecord,
    token: string,
    item: InstagramPublishMedia,
    opts: { caption?: string; reel?: boolean; isCarouselItem?: boolean },
  ): Promise<string> {
    const body: Record<string, unknown> = {};
    if (item.type === 'image') body.image_url = item.url;
    else body.video_url = item.url;
    if (opts.caption) body.caption = opts.caption;
    if (opts.reel) body.media_type = 'REELS';
    if (opts.isCarouselItem) body.is_carousel_item = true;

    const response = await this.config.graphClient.request<{ id: string }>({
      method: 'POST',
      path: `/${channel.externalId}/media`,
      accessToken: token,
      body,
    });
    throwOnError(response);
    if (!response.data?.id)
      throw new Error('Instagram media container creation failed: no ID returned');
    return response.data.id;
  }

  private async createCarouselContainer(
    channel: ChannelRecord,
    token: string,
    childIds: string[],
    caption?: string,
  ): Promise<string> {
    const body: Record<string, unknown> = { media_type: 'CAROUSEL', children: childIds.join(',') };
    if (caption) body.caption = caption;

    const response = await this.config.graphClient.request<{ id: string }>({
      method: 'POST',
      path: `/${channel.externalId}/media`,
      accessToken: token,
      body,
    });
    throwOnError(response);
    if (!response.data?.id)
      throw new Error('Instagram carousel container creation failed: no ID returned');
    return response.data.id;
  }

  /** Polls container status until `FINISHED`, throwing on `ERROR`/`EXPIRED` or timeout. */
  private async waitUntilFinished(token: string, containerId: string): Promise<void> {
    const pollIntervalMs = this.config.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    const pollTimeoutMs = this.config.pollTimeoutMs ?? DEFAULT_POLL_TIMEOUT_MS;
    const deadline = Date.now() + pollTimeoutMs;

    for (;;) {
      const response = await this.config.graphClient.request<{ status_code: string }>({
        method: 'GET',
        path: `/${containerId}`,
        accessToken: token,
        query: { fields: 'status_code' },
      });
      throwOnError(response);
      const status = response.data?.status_code;

      if (status === 'FINISHED') return;
      if (status === 'ERROR' || status === 'EXPIRED') {
        throw new ProviderError(
          `Instagram media container failed to process: ${status}`,
          'container_failed',
          false,
        );
      }
      if (Date.now() >= deadline) {
        throw new ProviderError(
          'Instagram media container did not finish processing in time',
          'container_timeout',
          true,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
  }

  private async publishContainer(
    channel: ChannelRecord,
    token: string,
    containerId: string,
  ): Promise<PublishResult> {
    const response = await this.config.graphClient.request<{ id: string }>({
      method: 'POST',
      path: `/${channel.externalId}/media_publish`,
      accessToken: token,
      body: { creation_id: containerId },
    });
    throwOnError(response);
    if (!response.data?.id) throw new Error('Instagram media publish failed: no media ID returned');
    return { externalId: response.data.id };
  }

  async delete(channel: ChannelRecord, externalId: string): Promise<void> {
    const token = this.getToken(channel);
    const response = await this.config.graphClient.request<{ success: boolean }>({
      method: 'DELETE',
      path: `/${externalId}`,
      accessToken: token,
    });
    throwOnError(response);
  }

  /** Uses the feed/carousel metric set; Reels expose `plays` instead of `impressions`, not distinguished here. */
  async insights(channel: ChannelRecord, externalId: string): Promise<Insights> {
    const token = this.getToken(channel);
    const response = await this.config.graphClient.request<{
      data: Array<{
        name: string;
        values?: Array<{ value: number }>;
        total_value?: { value: number };
      }>;
    }>({
      method: 'GET',
      path: `/${externalId}/insights`,
      accessToken: token,
      query: { metric: 'impressions,reach,likes,comments,saved' },
    });
    throwOnError(response);

    const result: Insights = {};
    for (const metric of response.data?.data ?? []) {
      const value = metric.values?.[0]?.value ?? metric.total_value?.value;
      if (value === undefined) continue;
      if (metric.name === 'impressions') result.impressions = value;
      else if (metric.name === 'reach') result.reach = value;
      else if (metric.name === 'likes') result.likes = value;
      else if (metric.name === 'comments') result.comments = value;
      else if (metric.name === 'saved') result.saves = value;
    }
    return result;
  }
}
