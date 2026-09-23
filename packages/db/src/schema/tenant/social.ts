/**
 * Publishing tables (spec §7.5, §13.7, §13.8)
 *
 * - `social_posts`: authored once, targets selected per channel
 * - `social_post_targets`: one row per channel the post is (or was) published to
 */

import { channels } from './channels.js';
import { users } from './users.js';
import { t } from '../../dsl/index.js';

/**
 * A post authored in the panel. `media` holds `files` ids in publish order;
 * `scheduled_at` is stored in UTC (spec §13.7).
 */
export const socialPosts = t.table(
  'social_posts',
  {
    id: t.id(),
    authorId: t.uuidRef('author_id').references(() => users.id, { onDelete: 'set null' }),
    body: t.text('body'),
    media: t.json('media').$type<string[]>().notNull().default([]),
    scheduledAt: t.timestamp('scheduled_at'),
    /** 'draft', 'scheduled', 'publishing', 'published', 'partially_failed', 'failed'. */
    status: t
      .enum('status', [
        'draft',
        'scheduled',
        'publishing',
        'published',
        'partially_failed',
        'failed',
      ])
      .notNull()
      .default('draft'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [
    t.index('social_posts_status_idx').on(cols.status),
    t.index('social_posts_scheduled_at_idx').on(cols.scheduledAt),
    t.index('social_posts_author_idx').on(cols.authorId),
  ],
);

/**
 * One channel a post is published to. `external_post_id` is the durable marker checked before
 * any provider call, so a retried job never creates a duplicate remote post (spec §12.5, §13.7).
 */
export const socialPostTargets = t.table(
  'social_post_targets',
  {
    id: t.id(),
    postId: t
      .uuidRef('post_id')
      .notNull()
      .references(() => socialPosts.id, { onDelete: 'cascade' }),
    channelId: t
      .uuidRef('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    /** Set once the provider accepts the post; checked before any provider call on retry. */
    externalPostId: t.text('external_post_id', { length: 256 }),
    /** 'pending', 'publishing', 'published', 'failed'. */
    status: t
      .enum('status', ['pending', 'publishing', 'published', 'failed'])
      .notNull()
      .default('pending'),
    error: t.text('error', { length: 1024 }),
    publishedAt: t.timestamp('published_at'),
    /** Impressions, reach, engagement (Pages) or likes/comments/saves (Instagram); spec §13.8. */
    insights: t.json('insights').$type<Record<string, number>>(),
    insightsFetchedAt: t.timestamp('insights_fetched_at'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [
    t.index('social_post_targets_post_idx').on(cols.postId),
    t.index('social_post_targets_channel_idx').on(cols.channelId),
    t.index('social_post_targets_status_idx').on(cols.status),
    t.unique('social_post_targets_post_channel_uq').on(cols.postId, cols.channelId),
  ],
);
