/**
 * Facebook/Instagram publishing connector and MediaPolicy tests (spec §13.7, acceptance criteria 1-3, 6)
 *
 * `MetaGraphClient.request` is spied directly (same convention as the WhatsApp media-fetch test in
 * meta-connectors.test.ts) rather than routed through MockAgent: these connectors make several
 * sequential Graph calls per publish (container create, poll, publish), so asserting on the
 * sequence of `request` calls is clearer than stacking HTTP intercepts.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

import { envKeyProvider, encrypt, aad } from '@mjolnir/crypto';

import type { ChannelRecord } from '../src/core/index.js';
import { MediaPolicyError } from '../src/core/index.js';
import { FacebookPublishingConnector } from '../src/meta/facebook-publishing.js';
import { MetaGraphClient } from '../src/meta/graph.js';
import type { Logger } from '../src/meta/graph.js';
import { InstagramPublishingConnector } from '../src/meta/instagram-publishing.js';
import { DefaultMetaMediaPolicy } from '../src/meta/media-policy.js';

const mockLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

const keys = envKeyProvider(new Map([['k1', Buffer.alloc(32, 9).toString('base64')]]), 'k1');

const facebookChannel: ChannelRecord = {
  id: 'channel-fb-1',
  externalId: 'page-id-1',
  type: 'facebook',
  accessTokenEnc: encrypt(
    keys,
    'test-page-token',
    aad('channels', 'access_token_enc', 'channel-fb-1'),
  ),
};

const instagramChannel: ChannelRecord = {
  id: 'channel-ig-1',
  externalId: 'ig-user-id-1',
  type: 'instagram',
  accessTokenEnc: encrypt(
    keys,
    'test-ig-token',
    aad('channels', 'access_token_enc', 'channel-ig-1'),
  ),
};

describe('FacebookPublishingConnector', () => {
  let graphClient: MetaGraphClient;
  let connector: FacebookPublishingConnector;

  beforeEach(() => {
    graphClient = new MetaGraphClient({
      appId: 'test-app-id',
      appSecret: 'test-app-secret',
      version: 'v23.0',
      logger: mockLogger,
      fetch: vi.fn(),
    });
    connector = new FacebookPublishingConnector({ graphClient, keys });
  });

  it('publishes a text/link post to the feed', async () => {
    const requestSpy = vi
      .spyOn(graphClient, 'request')
      .mockResolvedValue({ data: { id: 'post-1' } });

    const result = await connector.publish(facebookChannel, {
      message: 'hello world',
      link: 'https://example.com',
    });

    expect(result).toEqual({ externalId: 'post-1', url: 'https://www.facebook.com/post-1' });
    expect(requestSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        path: '/page-id-1/feed',
        body: { message: 'hello world', link: 'https://example.com' },
      }),
    );
  });

  it('publishes a single photo directly, preferring post_id over id', async () => {
    const requestSpy = vi
      .spyOn(graphClient, 'request')
      .mockResolvedValue({ data: { id: 'photo-1', post_id: 'post-2' } });

    const result = await connector.publish(facebookChannel, {
      message: 'caption',
      media: [{ type: 'image', url: 'https://files.example.com/a.jpg' }],
    });

    expect(result.externalId).toBe('post-2');
    expect(requestSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/page-id-1/photos',
        body: { url: 'https://files.example.com/a.jpg', published: true, caption: 'caption' },
      }),
    );
  });

  it('uploads multiple photos unpublished then attaches them to a feed post', async () => {
    const requestSpy = vi
      .spyOn(graphClient, 'request')
      .mockResolvedValueOnce({ data: { id: 'unpub-1' } })
      .mockResolvedValueOnce({ data: { id: 'unpub-2' } })
      .mockResolvedValueOnce({ data: { id: 'post-3' } });

    const result = await connector.publish(facebookChannel, {
      message: 'gallery',
      media: [
        { type: 'image', url: 'https://files.example.com/a.jpg' },
        { type: 'image', url: 'https://files.example.com/b.jpg' },
      ],
    });

    expect(result.externalId).toBe('post-3');
    expect(requestSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        path: '/page-id-1/photos',
        body: { url: 'https://files.example.com/a.jpg', published: false },
      }),
    );
    expect(requestSpy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        path: '/page-id-1/photos',
        body: { url: 'https://files.example.com/b.jpg', published: false },
      }),
    );
    expect(requestSpy).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        path: '/page-id-1/feed',
        body: {
          message: 'gallery',
          'attached_media[0]': JSON.stringify({ media_fbid: 'unpub-1' }),
          'attached_media[1]': JSON.stringify({ media_fbid: 'unpub-2' }),
        },
      }),
    );
  });

  it('publishes a video via the file_url ingestion path', async () => {
    const requestSpy = vi
      .spyOn(graphClient, 'request')
      .mockResolvedValue({ data: { id: 'video-1' } });

    const result = await connector.publish(facebookChannel, {
      message: 'watch this',
      media: [{ type: 'video', url: 'https://files.example.com/v.mp4' }],
    });

    expect(result).toEqual({ externalId: 'video-1', url: 'https://www.facebook.com/video-1' });
    expect(requestSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/page-id-1/videos',
        body: { file_url: 'https://files.example.com/v.mp4', description: 'watch this' },
      }),
    );
  });

  it('rejects more than one video per post', async () => {
    await expect(
      connector.publish(facebookChannel, {
        media: [
          { type: 'video', url: 'https://files.example.com/v1.mp4' },
          { type: 'video', url: 'https://files.example.com/v2.mp4' },
        ],
      }),
    ).rejects.toMatchObject({ code: 'too_many_videos' });
  });

  it('deletes a published post', async () => {
    const requestSpy = vi
      .spyOn(graphClient, 'request')
      .mockResolvedValue({ data: { success: true } });

    await connector.delete(facebookChannel, 'post-1');

    expect(requestSpy).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'DELETE', path: '/post-1' }),
    );
  });

  it('maps insights metrics into the normalized shape', async () => {
    vi.spyOn(graphClient, 'request').mockResolvedValue({
      data: {
        data: [
          { name: 'post_impressions', values: [{ value: 100 }] },
          { name: 'post_engaged_users', values: [{ value: 12 }] },
          { name: 'post_reactions_like_total', values: [{ value: 5 }] },
        ],
      },
    });

    const insights = await connector.insights?.(facebookChannel, 'post-1');

    expect(insights).toEqual({ impressions: 100, engagement: 12, likes: 5 });
  });

  it('maps a rate-limited response to a retryable ProviderError', async () => {
    vi.spyOn(graphClient, 'request').mockResolvedValue({
      error: { message: 'Rate limited', type: 'OAuthException', code: 429 },
    });

    await expect(connector.publish(facebookChannel, { message: 'hi' })).rejects.toMatchObject({
      code: '429',
      retryable: true,
    });
  });

  it('maps an invalid-token response to a non-retryable ProviderError', async () => {
    vi.spyOn(graphClient, 'request').mockResolvedValue({
      error: { message: 'Invalid OAuth access token', type: 'OAuthException', code: 190 },
    });

    await expect(connector.publish(facebookChannel, { message: 'hi' })).rejects.toMatchObject({
      code: '190',
      retryable: false,
    });
  });
});

describe('InstagramPublishingConnector', () => {
  let graphClient: MetaGraphClient;
  let connector: InstagramPublishingConnector;

  beforeEach(() => {
    graphClient = new MetaGraphClient({
      appId: 'test-app-id',
      appSecret: 'test-app-secret',
      version: 'v23.0',
      logger: mockLogger,
      fetch: vi.fn(),
    });
    connector = new InstagramPublishingConnector({
      graphClient,
      keys,
      pollIntervalMs: 5,
      pollTimeoutMs: 200,
    });
  });

  it('publishes a single image: container create, poll to FINISHED, then media_publish', async () => {
    const requestSpy = vi
      .spyOn(graphClient, 'request')
      .mockResolvedValueOnce({ data: { id: 'container-1' } }) // create container
      .mockResolvedValueOnce({ data: { status_code: 'IN_PROGRESS' } }) // poll 1
      .mockResolvedValueOnce({ data: { status_code: 'FINISHED' } }) // poll 2
      .mockResolvedValueOnce({ data: { id: 'media-1' } }); // publish

    const result = await connector.publish(instagramChannel, {
      message: 'a photo',
      media: [{ type: 'image', url: 'https://files.example.com/a.jpg' }],
    });

    expect(result).toEqual({ externalId: 'media-1' });
    expect(requestSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        path: '/ig-user-id-1/media',
        body: { image_url: 'https://files.example.com/a.jpg', caption: 'a photo' },
      }),
    );
    expect(requestSpy).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({
        path: '/ig-user-id-1/media_publish',
        body: { creation_id: 'container-1' },
      }),
    );
  });

  it('publishes a Reel with media_type=REELS', async () => {
    vi.spyOn(graphClient, 'request')
      .mockResolvedValueOnce({ data: { id: 'container-2' } })
      .mockResolvedValueOnce({ data: { status_code: 'FINISHED' } })
      .mockResolvedValueOnce({ data: { id: 'media-2' } });

    await connector.publish(instagramChannel, {
      media: [{ type: 'video', url: 'https://files.example.com/r.mp4' }],
      reel: true,
    });

    expect(graphClient.request).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        body: { video_url: 'https://files.example.com/r.mp4', media_type: 'REELS' },
      }),
    );
  });

  it('publishes a carousel: one child container per item, then a parent container', async () => {
    const requestSpy = vi
      .spyOn(graphClient, 'request')
      .mockResolvedValueOnce({ data: { id: 'child-1' } })
      .mockResolvedValueOnce({ data: { status_code: 'FINISHED' } })
      .mockResolvedValueOnce({ data: { id: 'child-2' } })
      .mockResolvedValueOnce({ data: { status_code: 'FINISHED' } })
      .mockResolvedValueOnce({ data: { id: 'parent-1' } })
      .mockResolvedValueOnce({ data: { status_code: 'FINISHED' } })
      .mockResolvedValueOnce({ data: { id: 'media-3' } });

    const result = await connector.publish(instagramChannel, {
      message: 'carousel caption',
      media: [
        { type: 'image', url: 'https://files.example.com/a.jpg' },
        { type: 'image', url: 'https://files.example.com/b.jpg' },
      ],
    });

    expect(result).toEqual({ externalId: 'media-3' });
    expect(requestSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        body: { image_url: 'https://files.example.com/a.jpg', is_carousel_item: true },
      }),
    );
    expect(requestSpy).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        body: { image_url: 'https://files.example.com/b.jpg', is_carousel_item: true },
      }),
    );
    expect(requestSpy).toHaveBeenNthCalledWith(
      5,
      expect.objectContaining({
        body: { media_type: 'CAROUSEL', children: 'child-1,child-2', caption: 'carousel caption' },
      }),
    );
  });

  it('rejects a carousel with more than 10 items', async () => {
    const media = Array.from({ length: 11 }, (_, i) => ({
      type: 'image' as const,
      url: `https://files.example.com/${i}.jpg`,
    }));
    await expect(connector.publish(instagramChannel, { media })).rejects.toMatchObject({
      code: 'too_many_items',
    });
  });

  it('throws a non-retryable error when the container reports ERROR', async () => {
    vi.spyOn(graphClient, 'request')
      .mockResolvedValueOnce({ data: { id: 'container-3' } })
      .mockResolvedValueOnce({ data: { status_code: 'ERROR' } });

    await expect(
      connector.publish(instagramChannel, {
        media: [{ type: 'video', url: 'https://files.example.com/v.mp4' }],
      }),
    ).rejects.toMatchObject({ code: 'container_failed', retryable: false });
  });

  it('throws a retryable error when polling exceeds the timeout', async () => {
    vi.spyOn(graphClient, 'request').mockImplementation(async (req) => {
      if (req.method === 'POST' && req.path === '/ig-user-id-1/media')
        return { data: { id: 'container-4' } };
      return { data: { status_code: 'IN_PROGRESS' } };
    });

    await expect(
      connector.publish(instagramChannel, {
        media: [{ type: 'video', url: 'https://files.example.com/v.mp4' }],
      }),
    ).rejects.toMatchObject({ code: 'container_timeout', retryable: true });
  });

  it('deletes published media', async () => {
    const requestSpy = vi
      .spyOn(graphClient, 'request')
      .mockResolvedValue({ data: { success: true } });

    await connector.delete(instagramChannel, 'media-1');

    expect(requestSpy).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'DELETE', path: '/media-1' }),
    );
  });

  it('maps insights metrics into the normalized shape', async () => {
    vi.spyOn(graphClient, 'request').mockResolvedValue({
      data: {
        data: [
          { name: 'impressions', values: [{ value: 200 }] },
          { name: 'reach', values: [{ value: 150 }] },
          { name: 'saved', values: [{ value: 3 }] },
        ],
      },
    });

    const insights = await connector.insights?.(instagramChannel, 'media-1');

    expect(insights).toEqual({ impressions: 200, reach: 150, saves: 3 });
  });
});

describe('DefaultMetaMediaPolicy', () => {
  let policy: DefaultMetaMediaPolicy;

  beforeEach(() => {
    policy = new DefaultMetaMediaPolicy();
  });

  it('accepts a 4:5 JPEG within the Instagram feed limits (acceptance criterion 3)', () => {
    const violations = policy.validate('instagram_feed', {
      mimeType: 'image/jpeg',
      size: 2 * 1024 * 1024,
      width: 1080,
      height: 1350, // 4:5
    });

    expect(violations).toEqual([]);
  });

  it('rejects a 30 MB video for the Instagram feed (acceptance criterion 3)', () => {
    const violations = policy.validate('instagram_feed', {
      mimeType: 'video/mp4',
      size: 30 * 1024 * 1024,
      width: 1080,
      height: 1080,
      durationMs: 15_000,
    });

    expect(violations).toContainEqual(expect.objectContaining({ code: 'media.too_large' }));
    expect(() =>
      policy.assert('instagram_feed', {
        mimeType: 'video/mp4',
        size: 30 * 1024 * 1024,
        width: 1080,
        height: 1080,
        durationMs: 15_000,
      }),
    ).toThrow(MediaPolicyError);
  });

  it('rejects an unsupported Instagram feed image format', () => {
    const violations = policy.validate('instagram_feed', {
      mimeType: 'image/png',
      size: 1024,
      width: 1080,
      height: 1080,
    });
    expect(violations).toContainEqual(
      expect.objectContaining({ code: 'media.unsupported_format' }),
    );
  });

  it('rejects an aspect ratio outside the Instagram feed range', () => {
    const violations = policy.validate('instagram_feed', {
      mimeType: 'image/jpeg',
      size: 1024,
      width: 1080,
      height: 300, // ~3.6:1, way over the 1.91:1 max
    });
    expect(violations).toContainEqual(expect.objectContaining({ code: 'media.aspect_ratio' }));
  });

  it('accepts a PNG for the Facebook feed', () => {
    const violations = policy.validate('facebook_feed', {
      mimeType: 'image/png',
      size: 1024,
      width: 1200,
      height: 630,
    });
    expect(violations).toEqual([]);
  });

  it('accepts a vertical Reel within duration limits', () => {
    const violations = policy.validate('instagram_reel', {
      mimeType: 'video/mp4',
      size: 50 * 1024 * 1024,
      width: 1080,
      height: 1920,
      durationMs: 20_000,
    });
    expect(violations).toEqual([]);
  });

  it('rejects a Reel shorter than the minimum duration', () => {
    const violations = policy.validate('instagram_reel', {
      mimeType: 'video/mp4',
      size: 1024,
      durationMs: 1_000,
    });
    expect(violations).toContainEqual(
      expect.objectContaining({ code: 'media.duration_too_short' }),
    );
  });

  it('returns every violation, not just the first', () => {
    const violations = policy.validate('instagram_feed', {
      mimeType: 'image/gif',
      size: 20 * 1024 * 1024,
      width: 100,
      height: 1000,
    });
    const codes = violations.map((v) => v.code);
    expect(codes).toContain('media.unsupported_format');
    expect(codes).toContain('media.too_large');
    expect(codes).toContain('media.aspect_ratio');
    expect(codes).toContain('media.dimension_too_small');
  });
});
