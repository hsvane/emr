/**
 * Publishing jobs (spec §12.5, §12.6, §13.7, §13.8)
 *
 * - `publishing.publish`: publish one target; the durable marker `external_post_id` is checked
 *   before any provider call so a crashed worker never creates a duplicate remote post
 * - `publishing.delete`: best-effort remote deletion after a post is deleted
 * - cron `publishing.scheduler`: per-minute, enqueues due scheduled posts (not configurable)
 * - cron `publishing.insights`: every 6 h, refreshes insights of targets published in the last
 *   30 days (configurable, tenant-adjustable, at most hourly)
 */

import {
  FacebookPublishingConnector,
  InstagramPublishingConnector,
  MetaGraphClient,
  ProviderError,
  type ChannelRecord,
  type PublishingConnector,
} from '@mjolnir/integrations';

import {
  findDuePosts,
  getPostById,
  getTargetById,
  listPublishedTargetsSince,
  listTargetsByPost,
  updateTarget,
} from './repository.js';
import {
  extractLink,
  finalizePostStatus,
  mediaKind,
  startPublishing,
  targetTypeFor,
} from './service.js';
import type { RequestContext } from '../../lib/context.js';
import {
  defineCron,
  defineJob,
  type CronRunInfo,
  type JobRunInfo,
} from '../../lib/jobs-registry.js';
import { safeFetch } from '../../lib/safe-fetch.js';
import { findFileById, type FileRow } from '../files/repository.js';
import { PUBLISHING_MEDIA_URL_TTL_SECONDS, fileTokenCodec, urlFor } from '../files/service.js';
import { getChannelById, type ChannelRow } from '../integrations/repository.js';

export interface PublishingPublishPayload extends Record<string, unknown> {
  tenantId: string;
  postId: string;
  targetId: string;
}

export interface PublishingDeletePayload extends Record<string, unknown> {
  tenantId: string;
  channelId: string;
  externalPostId: string;
}

/** Insights are refreshed for targets published within this window (spec §13.8). */
const INSIGHTS_WINDOW_DAYS = 30;
/** Due posts picked per scheduler tick; anything beyond waits for the next minute. */
const SCHEDULER_BATCH = 100;

/**
 * Provider error codes the publishing connectors throw (`packages/integrations/src/meta/*`)
 * mapped to keys under `publishing:errors.*` (spec §15.2). Anything else — raw Graph API codes —
 * falls back to `provider_error`; the raw provider message is logged, never stored in
 * `social_post_targets.error`, which is user-facing (CLAUDE.md hard rule 9).
 */
const KNOWN_PROVIDER_ERROR_CODES = new Set([
  'invalid_payload',
  'too_many_items',
  'too_many_videos',
  'invalid_media_type',
  'not_supported',
  'container_failed',
  'container_timeout',
]);

function mapProviderErrorCode(code: string | number): string {
  const key = String(code);
  return KNOWN_PROVIDER_ERROR_CODES.has(key) ? key : 'provider_error';
}

function graphClientFor(
  ctx: RequestContext,
  services: JobRunInfo['services'] | CronRunInfo['services'],
) {
  return new MetaGraphClient({
    appId: services.config.META_APP_ID,
    appSecret: services.config.META_APP_SECRET,
    version: services.config.META_GRAPH_VERSION,
    logger: ctx.log,
    fetch: (url, init) => safeFetch(url, init),
  });
}

/** Facebook Pages and Instagram accounts publish; WhatsApp is inbox-only. */
function connectorFor(
  ctx: RequestContext,
  services: JobRunInfo['services'] | CronRunInfo['services'],
  channelType: ChannelRow['type'],
): PublishingConnector | null {
  const graphClient = graphClientFor(ctx, services);
  const keys = services.data.keys;
  switch (channelType) {
    case 'facebook':
      return new FacebookPublishingConnector({ graphClient, keys });
    case 'instagram':
      return new InstagramPublishingConnector({ graphClient, keys });
    default:
      return null;
  }
}

function channelRecord(channel: ChannelRow): ChannelRecord {
  return {
    id: channel.id,
    externalId: channel.externalId,
    type: channel.type,
    accessTokenEnc: channel.accessTokenEnc,
  };
}

/** Marks a target failed with a catalog key and re-derives the post status, in one transaction. */
async function failTarget(
  ctx: RequestContext,
  postId: string,
  targetId: string,
  errorKey: string,
): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    await updateTarget(tx, targetId, { status: 'failed', error: errorKey });
    await ctx.audit({
      action: 'post_target.failed',
      entityType: 'post_target',
      entityId: targetId,
      after: { status: 'failed', error: errorKey },
    });
    await finalizePostStatus(tx, postId);
  });
}

export const publishingPublish = defineJob<PublishingPublishPayload>({
  name: 'publishing.publish',
  queue: 'publishing',
  maxAttempts: 5,
  async handler(ctx, payload, job) {
    // Read-after-write: the enqueueing transaction just committed these rows (§7.3).
    const target = await getTargetById(ctx.db.write, payload.targetId);
    if (!target || target.postId !== payload.postId) {
      ctx.log.warn({ targetId: payload.targetId }, 'Publish target not found; dropping job');
      return;
    }
    // Durable idempotency marker (acceptance criterion 4): a worker that died after the provider
    // call but before finalizing only re-derives the post status, never re-publishes.
    if (target.externalPostId) {
      await ctx.db.transaction(async (tx) => {
        if (target.status !== 'published') {
          await updateTarget(tx, target.id, {
            status: 'published',
            error: null,
            publishedAt: target.publishedAt ?? new Date(),
          });
        }
        await finalizePostStatus(tx, target.postId);
      });
      return;
    }
    if (target.status === 'published' || target.status === 'failed') {
      // Settled by a previous attempt (e.g. a retryable error at the last attempt); nothing to do.
      await finalizePostStatus(ctx.db.write, target.postId);
      return;
    }

    const post = await getPostById(ctx.db.write, target.postId);
    if (!post) {
      ctx.log.warn({ postId: payload.postId }, 'Post not found; dropping publish job');
      return;
    }
    const channel = await getChannelById(ctx.db.write, target.channelId);
    if (!channel) {
      await failTarget(ctx, post.id, target.id, 'channel_not_found');
      return;
    }
    if (channel.status !== 'active') {
      await failTarget(ctx, post.id, target.id, 'channel_inactive');
      return;
    }
    const connector = connectorFor(ctx, job.services, channel.type);
    if (!connector) {
      await failTarget(ctx, post.id, target.id, 'channel_unsupported');
      return;
    }

    await updateTarget(ctx.db.write, target.id, { status: 'publishing' });

    try {
      const files: FileRow[] = [];
      for (const fileId of post.media) {
        const file = await findFileById(ctx.db.write, fileId);
        if (!file || file.deletedAt) {
          await failTarget(ctx, post.id, target.id, 'media_not_found');
          return;
        }
        files.push(file);
      }

      // Temporary public media URLs, minted per attempt with a short TTL and never persisted (§13.7).
      const deps = {
        config: job.services.config,
        tokens: fileTokenCodec(job.services.config.SECURITY_STATE_SECRET),
      };
      const media: Array<{ type: 'image' | 'video'; url: string }> = [];
      for (const file of files) {
        const kind = mediaKind(file.mime);
        if (kind === 'other') {
          await failTarget(ctx, post.id, target.id, 'invalid_media_type');
          return;
        }
        const { url } = await urlFor(ctx, deps, file.id, undefined, {
          ttlSecondsOverride: PUBLISHING_MEDIA_URL_TTL_SECONDS,
        });
        media.push({ type: kind, url });
      }

      const message = post.body ?? undefined;
      const link = extractLink(post.body);
      const payloadForProvider: Record<string, unknown> =
        channel.type === 'facebook'
          ? { ...(message ? { message } : {}), ...(link ? { link } : {}), media }
          : {
              ...(message ? { message } : {}),
              media,
              reel: targetTypeFor(channel.type, files) === 'instagram_reel',
            };

      const result = await connector.publish(channelRecord(channel), payloadForProvider);

      await ctx.db.transaction(async (tx) => {
        await updateTarget(tx, target.id, {
          status: 'published',
          externalPostId: result.externalId,
          error: null,
          publishedAt: new Date(),
        });
        await ctx.audit({
          action: 'post_target.published',
          entityType: 'post_target',
          entityId: target.id,
          before: { status: target.status },
          after: { status: 'published', externalPostId: result.externalId },
        });
        await finalizePostStatus(tx, post.id);
      });
      ctx.log.info(
        { postId: post.id, targetId: target.id, channelId: channel.id },
        'Post target published',
      );
    } catch (error) {
      const lastAttempt = job.attempt >= job.maxAttempts;
      if (error instanceof ProviderError && !error.retryable) {
        const errorKey = mapProviderErrorCode(error.code);
        await failTarget(ctx, post.id, target.id, errorKey);
        ctx.log.warn(
          {
            postId: post.id,
            targetId: target.id,
            errorKey,
            providerCode: error.code,
            providerMessage: error.message,
          },
          'Post target publish failed (non-retryable)',
        );
        return;
      }
      const errorMsg = error instanceof Error ? error.message : String(error);
      if (lastAttempt) {
        // Out of attempts: settle the target so the post never stays `publishing` forever, then
        // rethrow so the queue records the failure (CLAUDE.md hard rule 13).
        await failTarget(ctx, post.id, target.id, 'provider_error');
        ctx.log.error(
          { postId: post.id, targetId: target.id, error: errorMsg },
          'Post target publish failed (attempts exhausted)',
        );
        throw error;
      }
      // Back to `pending` so a resumed attempt is distinguishable from an in-flight one.
      await updateTarget(ctx.db.write, target.id, { status: 'pending' });
      ctx.log.warn(
        { postId: post.id, targetId: target.id, attempt: job.attempt, error: errorMsg },
        'Post target publish failed (retrying)',
      );
      throw error;
    }
  },
});

/** Remote deletion is best effort: the local row is already gone, so terminal errors are only logged. */
export const publishingDelete = defineJob<PublishingDeletePayload>({
  name: 'publishing.delete',
  queue: 'publishing',
  maxAttempts: 3,
  async handler(ctx, payload, job) {
    const channel = await getChannelById(ctx.db.read, payload.channelId);
    if (!channel || channel.status !== 'active') {
      ctx.log.warn(
        { channelId: payload.channelId, externalPostId: payload.externalPostId },
        'Cannot delete remote post: channel unavailable',
      );
      return;
    }
    const connector = connectorFor(ctx, job.services, channel.type);
    if (!connector) return;
    try {
      await connector.delete(channelRecord(channel), payload.externalPostId);
      ctx.log.info(
        { channelId: channel.id, externalPostId: payload.externalPostId },
        'Remote post deleted',
      );
    } catch (error) {
      if (error instanceof ProviderError && !error.retryable) {
        ctx.log.warn(
          {
            channelId: channel.id,
            externalPostId: payload.externalPostId,
            providerCode: error.code,
            providerMessage: error.message,
          },
          'Remote post deletion rejected by provider',
        );
        return;
      }
      throw error;
    }
  },
});

/**
 * Per-minute scheduler (spec §12.6): moves every due scheduled post of the tenant to
 * `publishing` and enqueues one publish job per target. `startPublishing` deduplicates by target,
 * so an overlapping tick or a manual run cannot double-publish.
 */
export const publishingScheduler = defineCron({
  key: 'publishing.scheduler',
  scope: 'tenant',
  queue: 'publishing',
  schedule: '* * * * *',
  configurable: false,
  tenantAdjustable: false,
  description: 'Enqueue scheduled posts whose time has come (runs every minute, not configurable).',
  async handler(ctx, run) {
    const now = new Date();
    // Write connection: the status flip that follows must see the row it selected (§7.3).
    const due = await findDuePosts(ctx.db.write, now, SCHEDULER_BATCH);
    for (const post of due) {
      if (run.signal.aborted) return;
      await ctx.db.transaction(async (tx) => {
        // Re-check under the transaction: a cancel or manual publish may have raced this tick.
        const fresh = await getPostById(tx, post.id);
        if (!fresh || fresh.status !== 'scheduled') return;
        const targets = await listTargetsByPost(tx, post.id);
        await startPublishing(
          ctx,
          tx,
          fresh,
          targets.map((row) => row.id),
          'post.scheduled_publish',
        );
      });
    }
    if (due.length > 0)
      ctx.log.info({ count: due.length }, 'Scheduled posts enqueued for publishing');
  },
});

/**
 * Insights refresh (spec §13.8): targets published in the last 30 days, least recently fetched
 * first. A rate-limit (retryable) provider error stops the run; the remaining targets are picked
 * up by the next tick. Other per-target errors are logged and skipped.
 */
export const publishingInsights = defineCron({
  key: 'publishing.insights',
  scope: 'tenant',
  queue: 'publishing',
  schedule: '0 */6 * * *',
  configurable: true,
  tenantAdjustable: true,
  minIntervalMinutes: 60,
  description: 'Refresh impressions, reach and engagement of posts published in the last 30 days.',
  async handler(ctx, run) {
    const since = new Date(Date.now() - INSIGHTS_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const targets = (await listPublishedTargetsSince(ctx.db.read, since)).sort((a, b) => {
      const at = a.insightsFetchedAt?.getTime() ?? 0;
      const bt = b.insightsFetchedAt?.getTime() ?? 0;
      return at - bt;
    });

    const connectors = new Map<
      string,
      { channel: ChannelRow; connector: PublishingConnector } | null
    >();
    let refreshed = 0;
    for (const target of targets) {
      if (run.signal.aborted) return;
      if (!target.externalPostId) continue;

      let entry = connectors.get(target.channelId);
      if (entry === undefined) {
        const channel = await getChannelById(ctx.db.read, target.channelId);
        const connector =
          channel && channel.status === 'active'
            ? connectorFor(ctx, run.services, channel.type)
            : null;
        entry = channel && connector ? { channel, connector } : null;
        connectors.set(target.channelId, entry);
      }
      if (!entry || !entry.connector.insights) continue;

      try {
        const insights = await entry.connector.insights(
          channelRecord(entry.channel),
          target.externalPostId,
        );
        const values: Record<string, number> = {};
        for (const [key, value] of Object.entries(insights)) {
          if (typeof value === 'number') values[key] = value;
        }
        await updateTarget(ctx.db.write, target.id, {
          insights: values,
          insightsFetchedAt: new Date(),
        });
        refreshed++;
      } catch (error) {
        if (error instanceof ProviderError && error.retryable) {
          ctx.log.warn(
            { targetId: target.id, providerCode: error.code, refreshed },
            'Insights refresh stopped: provider rate limit or outage; remaining targets wait for the next run',
          );
          return;
        }
        const errorMsg = error instanceof Error ? error.message : String(error);
        ctx.log.warn(
          { targetId: target.id, channelId: target.channelId, error: errorMsg },
          'Insights refresh failed for target',
        );
      }
    }
    ctx.log.info({ refreshed, total: targets.length }, 'Insights refresh finished');
  },
});

export default {
  jobs: [publishingPublish, publishingDelete],
  crons: [publishingScheduler, publishingInsights],
};
