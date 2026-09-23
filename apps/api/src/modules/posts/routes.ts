/**
 * Publishing routes (spec §13.7, §13.8)
 *
 * - GET    /v1/posts               List posts (status, channel, date range, cursor)
 * - POST   /v1/posts               Create a draft
 * - GET    /v1/posts/:id           Post with per-target status, errors and insights
 * - PATCH  /v1/posts/:id           Edit a draft/scheduled/failed post (targets replaced)
 * - DELETE /v1/posts/:id           Delete, removing remote posts of published targets
 * - POST   /v1/posts/:id/validate  Author-time validation (media policy per target)
 * - POST   /v1/posts/:id/publish   Publish now
 * - POST   /v1/posts/:id/schedule  Schedule (UTC; the panel displays `publishing.default_timezone`)
 * - POST   /v1/posts/:id/cancel    Scheduled → draft
 * - POST   /v1/posts/:id/retry     Re-publish only the failed targets
 */

import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import { Id, Paginated } from '@mjolnir/schemas';

import {
  CreatePostBody,
  Post,
  PostIssue,
  PostTarget,
  PostValidation,
  PostsListQuery,
  SchedulePostBody,
  UpdatePostBody,
} from './schemas.js';
import {
  cancelPost,
  createPost,
  deletePost,
  extractLink,
  getPost,
  listPosts,
  postCursor,
  publishNow,
  retryPost,
  schedulePost,
  updatePost,
  validatePost,
  type PostWithTargets,
} from './service.js';
import { errorResponses, ref } from '../../lib/schemas.js';

const IdParams = Type.Object({ id: Id });

function serializePost({ post, targets }: PostWithTargets) {
  const link = extractLink(post.body);
  return {
    id: post.id,
    media: post.media,
    status: post.status,
    createdAt: post.createdAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
    ...(post.authorId ? { authorId: post.authorId } : {}),
    ...(post.body ? { body: post.body } : {}),
    ...(link ? { link } : {}),
    ...(post.scheduledAt ? { scheduledAt: post.scheduledAt.toISOString() } : {}),
    targets: targets.map((target) => ({
      id: target.id,
      channelId: target.channelId,
      status: target.status,
      createdAt: target.createdAt.toISOString(),
      updatedAt: target.updatedAt.toISOString(),
      ...(target.channelType ? { channelType: target.channelType } : {}),
      ...(target.channelName ? { channelName: target.channelName } : {}),
      ...(target.externalPostId ? { externalPostId: target.externalPostId } : {}),
      ...(target.error ? { error: target.error } : {}),
      ...(target.publishedAt ? { publishedAt: target.publishedAt.toISOString() } : {}),
      ...(target.insights ? { insights: target.insights } : {}),
      ...(target.insightsFetchedAt
        ? { insightsFetchedAt: target.insightsFetchedAt.toISOString() }
        : {}),
    })),
  };
}

const postsRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.addSchema(PostTarget);
  app.addSchema(Post);
  app.addSchema(PostIssue);
  app.addSchema(PostValidation);

  const codec = postCursor(app.apiConfig.config.SECURITY_STATE_SECRET);

  app.get(
    '/v1/posts',
    {
      config: { permission: 'posts.read' },
      schema: {
        tags: ['posts'],
        summary: 'List posts',
        querystring: PostsListQuery,
        response: { 200: Paginated(ref(Post)), ...errorResponses },
      },
    },
    async (request) => {
      const { items, nextCursor } = await listPosts(request.ctx.db.read, codec, {
        limit: request.query.limit ?? 25,
        ...(request.query.status !== undefined ? { status: request.query.status } : {}),
        ...(request.query.channel !== undefined ? { channel: request.query.channel } : {}),
        ...(request.query.from !== undefined ? { from: request.query.from } : {}),
        ...(request.query.to !== undefined ? { to: request.query.to } : {}),
        ...(request.query.cursor !== undefined ? { cursor: request.query.cursor } : {}),
      });
      return { items: items.map(serializePost), nextCursor };
    },
  );

  app.post(
    '/v1/posts',
    {
      config: { permission: 'posts.write' },
      schema: {
        tags: ['posts'],
        summary: 'Create a draft post',
        body: CreatePostBody,
        response: { 201: ref(Post), ...errorResponses },
      },
    },
    async (request, reply) => {
      const created = await createPost(request.ctx, request.body);
      return reply.code(201).send(serializePost(created));
    },
  );

  app.get(
    '/v1/posts/:id',
    {
      config: { permission: 'posts.read' },
      schema: {
        tags: ['posts'],
        summary: 'Get a post with its targets',
        params: IdParams,
        response: { 200: ref(Post), ...errorResponses },
      },
    },
    async (request) => serializePost(await getPost(request.ctx, request.params.id)),
  );

  app.patch(
    '/v1/posts/:id',
    {
      config: { permission: 'posts.write' },
      schema: {
        tags: ['posts'],
        summary: 'Edit a post that has not been published',
        params: IdParams,
        body: UpdatePostBody,
        response: { 200: ref(Post), ...errorResponses },
      },
    },
    async (request) =>
      serializePost(await updatePost(request.ctx, request.params.id, request.body)),
  );

  app.delete(
    '/v1/posts/:id',
    {
      config: { permission: 'posts.write' },
      schema: {
        tags: ['posts'],
        summary: 'Delete a post, removing the remote posts of published targets',
        params: IdParams,
        response: { 204: Type.Null(), ...errorResponses },
      },
    },
    async (request, reply) => {
      await deletePost(request.ctx, request.params.id);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/v1/posts/:id/validate',
    {
      config: { permission: 'posts.write' },
      schema: {
        tags: ['posts'],
        summary: 'Validate a post against the media policy of every target',
        params: IdParams,
        response: { 200: ref(PostValidation), ...errorResponses },
      },
    },
    async (request) => {
      const { post, targets } = await getPost(request.ctx, request.params.id);
      const issues = await validatePost(request.ctx, post, targets);
      return {
        valid: issues.length === 0,
        issues: issues.map((issue) => ({
          code: issue.code,
          message: issue.message,
          ...(issue.channelId ? { channelId: issue.channelId } : {}),
          ...(issue.fileId ? { fileId: issue.fileId } : {}),
        })),
      };
    },
  );

  app.post(
    '/v1/posts/:id/publish',
    {
      config: { permission: 'posts.publish' },
      schema: {
        tags: ['posts'],
        summary: 'Publish a post now',
        params: IdParams,
        response: { 200: ref(Post), ...errorResponses },
      },
    },
    async (request) => serializePost(await publishNow(request.ctx, request.params.id)),
  );

  app.post(
    '/v1/posts/:id/schedule',
    {
      config: { permission: 'posts.publish' },
      schema: {
        tags: ['posts'],
        summary: 'Schedule a post (UTC instant)',
        params: IdParams,
        body: SchedulePostBody,
        response: { 200: ref(Post), ...errorResponses },
      },
    },
    async (request) =>
      serializePost(await schedulePost(request.ctx, request.params.id, request.body.scheduledAt)),
  );

  app.post(
    '/v1/posts/:id/cancel',
    {
      config: { permission: 'posts.publish' },
      schema: {
        tags: ['posts'],
        summary: 'Cancel a scheduled post (back to draft)',
        params: IdParams,
        response: { 200: ref(Post), ...errorResponses },
      },
    },
    async (request) => serializePost(await cancelPost(request.ctx, request.params.id)),
  );

  app.post(
    '/v1/posts/:id/retry',
    {
      config: { permission: 'posts.publish' },
      schema: {
        tags: ['posts'],
        summary: 'Re-publish the failed targets of a post',
        params: IdParams,
        response: { 200: ref(Post), ...errorResponses },
      },
    },
    async (request) => serializePost(await retryPost(request.ctx, request.params.id)),
  );
};

export default postsRoutes;
