/**
 * Facebook Page publishing connector (spec §13.7)
 *
 * - Text and link posts to the Page feed
 * - Single photo (published directly) and multi-photo (unpublished photos attached to a feed post)
 * - Video, uploaded server-side from a temporary public media URL (`file_url`): `MetaGraphClient`
 *   only sends JSON bodies, so this uses Meta's `file_url` ingestion path instead of the chunked
 *   binary resumable-upload protocol — Meta fetches and transcodes the video from the URL we hand it.
 * - Delete and insights
 */

import { aad, decrypt, type KeyProvider } from '@mjolnir/crypto';

import type { MetaGraphClient } from './graph.js';
import type { ChannelRecord, Insights, PublishingConnector, PublishResult } from '../core/index.js';
import { ProviderError } from '../core/index.js';

export interface FacebookPublishingConnectorConfig {
  graphClient: MetaGraphClient;
  /** Decrypts `channel.accessTokenEnc` (AAD `channels|access_token_enc|<channelId>`, spec §14.4). */
  keys: KeyProvider;
}

/** A single media attachment, referencing a temporary public media URL (spec §13.7). */
export interface FacebookPublishMedia {
  type: 'image' | 'video';
  url: string;
}

/**
 * The post payload this connector expects, read out of `PublishingConnector.publish`'s untyped
 * `Record<string, unknown>` (the interface stays generic across providers; each connector owns
 * its own payload shape).
 */
export interface FacebookPublishPost {
  message?: string;
  link?: string;
  media?: FacebookPublishMedia[];
}

function throwOnError(response: { error?: { message: string; type: string; code: number } }): void {
  if (!response.error) return;
  const code = response.error.code || response.error.type;
  const retryable = code === 429 || (code as number) >= 500;
  throw new ProviderError(response.error.message, String(code), retryable);
}

export class FacebookPublishingConnector implements PublishingConnector {
  private config: FacebookPublishingConnectorConfig;

  constructor(config: FacebookPublishingConnectorConfig) {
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
    const post = rawPost as FacebookPublishPost;
    const token = this.getToken(channel);
    const media = post.media ?? [];

    if (media.length === 0) {
      return this.publishFeed(channel, token, post.message, post.link);
    }

    const video = media.find((m) => m.type === 'video');
    if (video) {
      if (media.length > 1) {
        throw new ProviderError(
          'Facebook Page posts support only one video per post',
          'too_many_videos',
          false,
        );
      }
      return this.publishVideo(channel, token, video.url, post.message);
    }

    if (media.length === 1) {
      const photo = media[0];
      if (!photo) throw new ProviderError('Missing media entry', 'invalid_payload', false);
      return this.publishSinglePhoto(channel, token, photo.url, post.message);
    }

    return this.publishMultiPhoto(channel, token, media, post.message);
  }

  private async publishFeed(
    channel: ChannelRecord,
    token: string,
    message?: string,
    link?: string,
  ): Promise<PublishResult> {
    const body: Record<string, unknown> = {};
    if (message) body.message = message;
    if (link) body.link = link;

    const response = await this.config.graphClient.request<{ id: string }>({
      method: 'POST',
      path: `/${channel.externalId}/feed`,
      accessToken: token,
      body,
    });
    throwOnError(response);
    if (!response.data?.id) throw new Error('Facebook feed publish failed: no post ID returned');
    return { externalId: response.data.id, url: `https://www.facebook.com/${response.data.id}` };
  }

  private async publishSinglePhoto(
    channel: ChannelRecord,
    token: string,
    url: string,
    message?: string,
  ): Promise<PublishResult> {
    const body: Record<string, unknown> = { url, published: true };
    if (message) body.caption = message;

    const response = await this.config.graphClient.request<{ id: string; post_id?: string }>({
      method: 'POST',
      path: `/${channel.externalId}/photos`,
      accessToken: token,
      body,
    });
    throwOnError(response);
    const externalId = response.data?.post_id ?? response.data?.id;
    if (!externalId) throw new Error('Facebook photo publish failed: no post ID returned');
    return { externalId, url: `https://www.facebook.com/${externalId}` };
  }

  private async publishMultiPhoto(
    channel: ChannelRecord,
    token: string,
    media: FacebookPublishMedia[],
    message?: string,
  ): Promise<PublishResult> {
    const attachedMedia: Array<{ media_fbid: string }> = [];
    for (const item of media) {
      if (item.type !== 'image') {
        throw new ProviderError(
          'Facebook multi-photo posts support images only',
          'invalid_media_type',
          false,
        );
      }
      const response = await this.config.graphClient.request<{ id: string }>({
        method: 'POST',
        path: `/${channel.externalId}/photos`,
        accessToken: token,
        body: { url: item.url, published: false },
      });
      throwOnError(response);
      if (!response.data?.id)
        throw new Error('Facebook unpublished photo upload failed: no ID returned');
      attachedMedia.push({ media_fbid: response.data.id });
    }

    // Graph API expects repeated `attached_media[N]` fields, each a JSON-encoded object.
    const feedBody: Record<string, unknown> = {};
    if (message) feedBody.message = message;
    attachedMedia.forEach((m, i) => {
      feedBody[`attached_media[${i}]`] = JSON.stringify(m);
    });

    const response = await this.config.graphClient.request<{ id: string }>({
      method: 'POST',
      path: `/${channel.externalId}/feed`,
      accessToken: token,
      body: feedBody,
    });
    throwOnError(response);
    if (!response.data?.id)
      throw new Error('Facebook multi-photo publish failed: no post ID returned');
    return { externalId: response.data.id, url: `https://www.facebook.com/${response.data.id}` };
  }

  private async publishVideo(
    channel: ChannelRecord,
    token: string,
    fileUrl: string,
    message?: string,
  ): Promise<PublishResult> {
    const body: Record<string, unknown> = { file_url: fileUrl };
    if (message) body.description = message;

    const response = await this.config.graphClient.request<{ id: string }>({
      method: 'POST',
      path: `/${channel.externalId}/videos`,
      accessToken: token,
      body,
    });
    throwOnError(response);
    if (!response.data?.id) throw new Error('Facebook video publish failed: no video ID returned');
    return { externalId: response.data.id, url: `https://www.facebook.com/${response.data.id}` };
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

  async insights(channel: ChannelRecord, externalId: string): Promise<Insights> {
    const token = this.getToken(channel);
    const response = await this.config.graphClient.request<{
      data: Array<{ name: string; values: Array<{ value: number }> }>;
    }>({
      method: 'GET',
      path: `/${externalId}/insights`,
      accessToken: token,
      query: { metric: 'post_impressions,post_engaged_users,post_reactions_like_total' },
    });
    throwOnError(response);

    const result: Insights = {};
    for (const metric of response.data?.data ?? []) {
      const value = metric.values[0]?.value;
      if (value === undefined) continue;
      if (metric.name === 'post_impressions') result.impressions = value;
      else if (metric.name === 'post_engaged_users') result.engagement = value;
      else if (metric.name === 'post_reactions_like_total') result.likes = value;
    }
    return result;
  }
}
