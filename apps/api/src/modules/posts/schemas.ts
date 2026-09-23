/**
 * Publishing API schemas (spec §13.7, §13.8)
 */

import { Type } from '@sinclair/typebox';

export const PostStatus = Type.Enum({
  draft: 'draft',
  scheduled: 'scheduled',
  publishing: 'publishing',
  published: 'published',
  partially_failed: 'partially_failed',
  failed: 'failed',
});

export const TargetStatus = Type.Enum({
  pending: 'pending',
  publishing: 'publishing',
  published: 'published',
  failed: 'failed',
});

export const PostTarget = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    channelId: Type.String({ format: 'uuid' }),
    channelType: Type.Optional(
      Type.Enum({ facebook: 'facebook', instagram: 'instagram', whatsapp: 'whatsapp' }),
    ),
    channelName: Type.Optional(Type.String()),
    status: TargetStatus,
    externalPostId: Type.Optional(Type.String()),
    /** Catalog key under `publishing.errors.*` (never the raw provider message). */
    error: Type.Optional(Type.String()),
    publishedAt: Type.Optional(Type.String({ format: 'date-time' })),
    insights: Type.Optional(Type.Record(Type.String(), Type.Number())),
    insightsFetchedAt: Type.Optional(Type.String({ format: 'date-time' })),
    createdAt: Type.String({ format: 'date-time' }),
    updatedAt: Type.String({ format: 'date-time' }),
  },
  { $id: 'PostTarget' },
);

export const Post = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    authorId: Type.Optional(Type.String({ format: 'uuid' })),
    body: Type.Optional(Type.String()),
    /** `files` ids in publish order. */
    media: Type.Array(Type.String({ format: 'uuid' })),
    /** First URL found in `body`; sent as the Facebook `link` and shown as the link preview. */
    link: Type.Optional(Type.String({ format: 'uri' })),
    scheduledAt: Type.Optional(Type.String({ format: 'date-time' })),
    status: PostStatus,
    targets: Type.Array(Type.Ref(PostTarget)),
    createdAt: Type.String({ format: 'date-time' }),
    updatedAt: Type.String({ format: 'date-time' }),
  },
  { $id: 'Post' },
);

export const PostsListQuery = Type.Object(
  {
    status: Type.Optional(PostStatus),
    channel: Type.Optional(Type.String({ format: 'uuid' })),
    /** Inclusive bounds on the post's effective date (`scheduledAt`, else `createdAt`). */
    from: Type.Optional(Type.String({ format: 'date-time' })),
    to: Type.Optional(Type.String({ format: 'date-time' })),
    cursor: Type.Optional(Type.String()),
    limit: Type.Optional(Type.Number({ default: 25, minimum: 1, maximum: 100 })),
  },
  { $id: 'PostsListQuery' },
);

export const CreatePostBody = Type.Object(
  {
    body: Type.Optional(Type.String({ maxLength: 5000 })),
    media: Type.Optional(Type.Array(Type.String({ format: 'uuid' }), { maxItems: 10 })),
    scheduledAt: Type.Optional(Type.String({ format: 'date-time' })),
    targets: Type.Optional(Type.Array(Type.String({ format: 'uuid' }), { maxItems: 50 })),
  },
  { $id: 'CreatePostBody' },
);

export const UpdatePostBody = Type.Object(
  {
    body: Type.Optional(Type.Union([Type.String({ maxLength: 5000 }), Type.Null()])),
    media: Type.Optional(Type.Array(Type.String({ format: 'uuid' }), { maxItems: 10 })),
    scheduledAt: Type.Optional(Type.Union([Type.String({ format: 'date-time' }), Type.Null()])),
    targets: Type.Optional(Type.Array(Type.String({ format: 'uuid' }), { maxItems: 50 })),
  },
  { $id: 'UpdatePostBody' },
);

export const SchedulePostBody = Type.Object(
  {
    scheduledAt: Type.String({ format: 'date-time' }),
  },
  { $id: 'SchedulePostBody' },
);

export const PostIssue = Type.Object(
  {
    channelId: Type.Optional(Type.String({ format: 'uuid' })),
    fileId: Type.Optional(Type.String({ format: 'uuid' })),
    /** `validation` catalog key (e.g. `media.too_large`, `post.empty`). */
    code: Type.String(),
    message: Type.String(),
  },
  { $id: 'PostIssue' },
);

export const PostValidation = Type.Object(
  {
    valid: Type.Boolean(),
    issues: Type.Array(Type.Ref(PostIssue)),
  },
  { $id: 'PostValidation' },
);
