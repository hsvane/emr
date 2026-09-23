/**
 * Publishing: posts, scheduling, the publish job and the crons (spec §13.7, §13.8).
 *
 * The memory queue runs jobs inline inside the request that enqueued them, so after
 * `POST /v1/posts/:id/publish` returns, the (mocked) provider has already been called and the
 * target rows reflect the outcome. Connectors are spied at the prototype so no network is touched.
 */
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { aad, encrypt, envKeyProvider } from '@mjolnir/crypto';
import { newId } from '@mjolnir/db';
import {
  FacebookPublishingConnector,
  InstagramPublishingConnector,
  ProviderError,
} from '@mjolnir/integrations';

import { startTestApp, TEST_KEY, type TestApp } from './support/app.js';
import { anonymous, asOwner, call, type Agent } from './support/auth.js';
import { multipartBody } from './support/multipart.js';
import { insertChannel } from '../src/modules/integrations/repository.js';
import { updatePost as updatePostRow, updateTarget } from '../src/modules/posts/repository.js';

interface TargetView {
  id: string;
  channelId: string;
  channelType?: string;
  status: string;
  externalPostId?: string;
  error?: string;
  publishedAt?: string;
  insights?: Record<string, number>;
  insightsFetchedAt?: string;
}

interface PostView {
  id: string;
  body?: string;
  media: string[];
  link?: string;
  scheduledAt?: string;
  status: string;
  targets: TargetView[];
}

interface Problem {
  code?: string;
  errors?: { path: string; code: string; message: string }[];
}

type TenantDb = Awaited<ReturnType<TestApp['data']['tenants']['routerFor']>>;

describe('Publishing: posts, jobs and crons (spec §13.7, §13.8)', () => {
  let t: TestApp;
  let owner: Agent;
  let db: TenantDb;
  let tenantId: string;
  let fbPublish: ReturnType<typeof vi.spyOn>;
  let fbDelete: ReturnType<typeof vi.spyOn>;
  let fbInsights: ReturnType<typeof vi.spyOn>;
  let igPublish: ReturnType<typeof vi.spyOn>;

  beforeAll(async () => {
    t = await startTestApp({
      config: {
        META_ENABLED: true,
        META_APP_ID: 'test-meta-app-id',
        META_APP_SECRET: 'test-meta-app-secret',
        META_LOGIN_CONFIG_ID: 'test-meta-login-config',
        META_WEBHOOK_VERIFY_TOKEN: 'test-meta-verify-token',
      },
    });
    owner = await asOwner(t);
    const tenant = await t.data.tenants.resolve({ slug: 'admin' });
    if (!tenant) throw new Error('admin tenant missing');
    tenantId = tenant.id;
    db = await t.data.tenants.routerFor(tenant);
    fbPublish = vi.spyOn(FacebookPublishingConnector.prototype, 'publish');
    fbDelete = vi.spyOn(FacebookPublishingConnector.prototype, 'delete');
    fbInsights = vi.spyOn(FacebookPublishingConnector.prototype, 'insights');
    igPublish = vi.spyOn(InstagramPublishingConnector.prototype, 'publish');
  }, 180_000);

  afterAll(async () => {
    fbPublish.mockRestore();
    fbDelete.mockRestore();
    fbInsights.mockRestore();
    igPublish.mockRestore();
    await t.close();
  });

  beforeEach(() => {
    let n = 0;
    fbPublish.mockReset().mockImplementation(async () => ({ externalId: `fb_${++n}` }));
    igPublish.mockReset().mockImplementation(async () => ({ externalId: `ig_${++n}` }));
    fbDelete.mockReset().mockResolvedValue(undefined);
    fbInsights.mockReset().mockResolvedValue({ impressions: 10, reach: 5 });
  });

  // --- Helpers ---------------------------------------------------------------

  /** An active channel with a real (encrypted) token, since the connector decrypts it before publishing. */
  async function seedChannel(
    type: 'facebook' | 'instagram' | 'whatsapp',
    status: 'active' | 'needs_reauth' = 'active',
  ) {
    const id = newId();
    const keys = envKeyProvider(new Map([['k1', TEST_KEY]]), 'k1');
    await insertChannel(db.write, {
      id,
      type,
      externalId: `${type}-${id}`,
      externalPlatformId: `platform-${id}`,
      name: `${type} ${id.slice(0, 6)}`,
      picture: null,
      accessTokenEnc: encrypt(keys, 'fake-access-token', aad('channels', 'access_token_enc', id)),
      status,
      mfaSender: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    return id;
  }

  /** Uploads a PNG of the given size through the files API and returns its id. */
  async function uploadPng(width = 400, height = 300): Promise<string> {
    const body = await sharp({ create: { width, height, channels: 3, background: '#3366cc' } })
      .png()
      .toBuffer();
    const res = await call(t, owner, {
      method: 'POST',
      url: '/v1/files',
      ...multipartBody([
        { name: 'file', value: body, filename: 'pic.png', contentType: 'image/png' },
      ]),
    });
    expect(res.statusCode).toBe(201);
    return (res.json() as { id: string }).id;
  }

  async function createPost(input: {
    body?: string;
    media?: string[];
    targets?: string[];
    scheduledAt?: string;
  }) {
    const res = await call(t, owner, { method: 'POST', url: '/v1/posts', payload: input });
    expect(res.statusCode).toBe(201);
    return res.json() as PostView;
  }

  async function getPost(id: string): Promise<PostView> {
    const res = await call(t, owner, { url: `/v1/posts/${id}` });
    expect(res.statusCode).toBe(200);
    return res.json() as PostView;
  }

  async function runCron(key: string) {
    const res = await call(t, owner, { method: 'POST', url: `/v1/crons/${key}/run` });
    expect(res.statusCode).toBe(202);
    const { id } = res.json() as { id: string };
    const runs = await call(t, owner, { url: `/v1/crons/${key}/runs` });
    expect(runs.statusCode).toBe(200);
    const mine = (runs.json() as { items: { id: string; status: string }[] }).items.find(
      (r) => r.id === id,
    );
    expect(mine?.status).toBe('succeeded');
  }

  // --- Authoring and validation -------------------------------------------------

  it('requires a session on every posts route', async () => {
    const anon = anonymous();
    expect((await call(t, anon, { url: '/v1/posts' })).statusCode).toBe(401);
    expect(
      (await call(t, anon, { method: 'POST', url: '/v1/posts', payload: {} })).statusCode,
    ).toBe(401);
  });

  it('creates a draft and reports validation issues to the author', async () => {
    const channel = await seedChannel('facebook');
    const post = await createPost({ body: 'Hello world', targets: [channel] });
    expect(post.status).toBe('draft');
    expect(post.targets).toHaveLength(1);
    expect(post.targets[0]).toMatchObject({
      channelId: channel,
      channelType: 'facebook',
      status: 'pending',
    });

    const ok = await call(t, owner, { method: 'POST', url: `/v1/posts/${post.id}/validate` });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ valid: true, issues: [] });

    const empty = await createPost({ body: '', targets: [] });
    const invalid = await call(t, owner, { method: 'POST', url: `/v1/posts/${empty.id}/validate` });
    expect(invalid.statusCode).toBe(200);
    const validation = invalid.json() as {
      valid: boolean;
      issues: { code: string; message: string }[];
    };
    expect(validation.valid).toBe(false);
    expect(validation.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(['post.no_targets', 'post.empty']),
    );
    for (const issue of validation.issues) expect(issue.message.length).toBeGreaterThan(0);
  });

  it('rejects media the target network does not accept before anything is enqueued', async () => {
    const instagram = await seedChannel('instagram');
    const png = await uploadPng();
    const post = await createPost({ body: 'PNG on Instagram', media: [png], targets: [instagram] });

    const validation = await call(t, owner, {
      method: 'POST',
      url: `/v1/posts/${post.id}/validate`,
    });
    const issues = (
      validation.json() as {
        valid: boolean;
        issues: { channelId?: string; fileId?: string; code: string }[];
      }
    ).issues;
    expect(issues).toContainEqual(
      expect.objectContaining({
        channelId: instagram,
        fileId: png,
        code: 'media.unsupported_format',
      }),
    );

    const publish = await call(t, owner, { method: 'POST', url: `/v1/posts/${post.id}/publish` });
    expect(publish.statusCode).toBe(422);
    const problem = publish.json() as Problem;
    expect(problem.code).toBe('post_invalid');
    expect(problem.errors).toContainEqual(
      expect.objectContaining({
        path: `targets.${instagram}.${png}`,
        code: 'media.unsupported_format',
      }),
    );
    expect(igPublish).not.toHaveBeenCalled();
    expect((await getPost(post.id)).status).toBe('draft');
  });

  it('refuses inactive channels and channels that cannot publish', async () => {
    const stale = await seedChannel('facebook', 'needs_reauth');
    const whatsapp = await seedChannel('whatsapp');
    const post = await createPost({ body: 'nope', targets: [stale, whatsapp] });
    const validation = await call(t, owner, {
      method: 'POST',
      url: `/v1/posts/${post.id}/validate`,
    });
    const issues = (validation.json() as { issues: { channelId?: string; code: string }[] }).issues;
    expect(issues).toContainEqual(
      expect.objectContaining({ channelId: stale, code: 'post.channel_inactive' }),
    );
    expect(issues).toContainEqual(
      expect.objectContaining({ channelId: whatsapp, code: 'post.channel_unsupported' }),
    );
  });

  // --- Publish now ---------------------------------------------------------------

  it('publishes now: text, link and an image reach the Facebook connector and the target records the remote id', async () => {
    const channel = await seedChannel('facebook');
    const png = await uploadPng();
    const post = await createPost({
      body: 'Read this https://example.com/article now',
      media: [png],
      targets: [channel],
    });
    expect(post.link).toBe('https://example.com/article');

    const res = await call(t, owner, { method: 'POST', url: `/v1/posts/${post.id}/publish` });
    expect(res.statusCode).toBe(200);
    const published = res.json() as PostView;
    expect(published.status).toBe('published');
    expect(published.targets[0]).toMatchObject({ status: 'published', externalPostId: 'fb_1' });
    expect(published.targets[0]?.publishedAt).toBeTruthy();
    expect(published.targets[0]?.error).toBeUndefined();

    expect(fbPublish).toHaveBeenCalledTimes(1);
    const [channelRecord, payload] = fbPublish.mock.calls[0] as [
      { id: string; type: string },
      { message?: string; link?: string; media: { url: string; mimeType: string }[] },
    ];
    expect(channelRecord).toMatchObject({ id: channel, type: 'facebook' });
    expect(payload.message).toBe('Read this https://example.com/article now');
    expect(payload.link).toBe('https://example.com/article');
    expect(payload.media).toHaveLength(1);
    expect(payload.media[0]?.url).toMatch(/^https?:\/\//);

    // Published posts are read-only and show up in the status filter.
    const patch = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/posts/${post.id}`,
      payload: { body: 'edited' },
    });
    expect(patch.statusCode).toBe(409);
    const list = await call(t, owner, { url: '/v1/posts?status=published' });
    expect(list.statusCode).toBe(200);
    expect((list.json() as { items: PostView[] }).items.map((p) => p.id)).toContain(post.id);
  });

  it('marks a partial failure per target and retries only the failed one', async () => {
    const good = await seedChannel('facebook');
    const bad = await seedChannel('facebook');
    fbPublish.mockImplementation(async (channel: { id: string }) => {
      if (channel.id === bad)
        throw new ProviderError('Graph said no', 'invalid_payload', false, 400);
      return { externalId: 'fb_good' };
    });
    const post = await createPost({ body: 'two pages', targets: [good, bad] });

    const res = await call(t, owner, { method: 'POST', url: `/v1/posts/${post.id}/publish` });
    expect(res.statusCode).toBe(200);
    const partial = res.json() as PostView;
    expect(partial.status).toBe('partially_failed');
    const byChannel = new Map(partial.targets.map((target) => [target.channelId, target]));
    expect(byChannel.get(good)).toMatchObject({ status: 'published', externalPostId: 'fb_good' });
    expect(byChannel.get(bad)).toMatchObject({ status: 'failed', error: 'invalid_payload' });
    expect(byChannel.get(bad)?.externalPostId).toBeUndefined();
    expect(fbPublish).toHaveBeenCalledTimes(2);

    // The raw provider message is logged, never stored or served.
    expect(JSON.stringify(partial)).not.toContain('Graph said no');

    fbPublish.mockReset().mockResolvedValue({ externalId: 'fb_retry' });
    const retry = await call(t, owner, { method: 'POST', url: `/v1/posts/${post.id}/retry` });
    expect(retry.statusCode).toBe(200);
    const fixed = retry.json() as PostView;
    expect(fixed.status).toBe('published');
    expect(fbPublish).toHaveBeenCalledTimes(1);
    expect((fbPublish.mock.calls[0] as [{ id: string }])[0].id).toBe(bad);
    expect(fixed.targets.find((target) => target.channelId === bad)).toMatchObject({
      status: 'published',
      externalPostId: 'fb_retry',
    });
    expect(fixed.targets.find((target) => target.channelId === good)?.externalPostId).toBe(
      'fb_good',
    );

    const again = await call(t, owner, { method: 'POST', url: `/v1/posts/${post.id}/retry` });
    expect(again.statusCode).toBe(409);
  });

  it('exhausts retries on transient provider errors and settles the target as provider_error', async () => {
    const channel = await seedChannel('facebook');
    fbPublish.mockRejectedValue(new ProviderError('rate limited', 4, true, 429));
    const post = await createPost({ body: 'flaky', targets: [channel] });

    const res = await call(t, owner, { method: 'POST', url: `/v1/posts/${post.id}/publish` });
    expect(res.statusCode).toBe(200);
    const failed = res.json() as PostView;
    expect(failed.status).toBe('failed');
    expect(failed.targets[0]).toMatchObject({ status: 'failed', error: 'provider_error' });
    expect(fbPublish).toHaveBeenCalledTimes(5);

    const dead = await t.queue.deadLetters({ tenantId });
    expect(
      dead.some((letter) => letter.name === 'publishing.publish' && letter.queue === 'publishing'),
    ).toBe(true);

    fbPublish.mockReset().mockResolvedValue({ externalId: 'fb_recovered' });
    const retry = await call(t, owner, { method: 'POST', url: `/v1/posts/${post.id}/retry` });
    expect(retry.statusCode).toBe(200);
    expect((retry.json() as PostView).status).toBe('published');
  });

  it('never publishes twice: a target that already has a remote id is finalized, not re-sent', async () => {
    const channel = await seedChannel('facebook');
    const post = await createPost({ body: 'once', targets: [channel] });
    const target = post.targets[0];
    if (!target) throw new Error('target missing');

    // A worker that died after the provider call but before finalizing leaves the marker behind.
    await updateTarget(db.write, target.id, { externalPostId: 'fb_already_there' });

    const res = await call(t, owner, { method: 'POST', url: `/v1/posts/${post.id}/publish` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'published' });
    expect((res.json() as PostView).targets[0]).toMatchObject({
      status: 'published',
      externalPostId: 'fb_already_there',
    });
    expect(fbPublish).not.toHaveBeenCalled();

    // The same job delivered again (at-least-once queue) is a no-op as well.
    await updateTarget(db.write, target.id, { status: 'pending' });
    await updatePostRow(db.write, post.id, { status: 'publishing' });
    await t.queue.enqueue(
      'publishing',
      {
        name: 'publishing.publish',
        tenantId,
        payload: { tenantId, postId: post.id, targetId: target.id },
      },
      { maxAttempts: 5 },
    );
    expect(fbPublish).not.toHaveBeenCalled();
    const after = await getPost(post.id);
    expect(after.status).toBe('published');
    expect(after.targets[0]).toMatchObject({
      status: 'published',
      externalPostId: 'fb_already_there',
    });
  });

  // --- Scheduling ------------------------------------------------------------------

  it('schedules a post, refuses past times, and the scheduler publishes it once due', async () => {
    const channel = await seedChannel('facebook');
    const post = await createPost({ body: 'later', targets: [channel] });

    const past = await call(t, owner, {
      method: 'POST',
      url: `/v1/posts/${post.id}/schedule`,
      payload: { scheduledAt: new Date(Date.now() - 60_000).toISOString() },
    });
    expect(past.statusCode).toBe(422);
    expect((past.json() as Problem).code).toBe('scheduled_at_past');

    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const scheduled = await call(t, owner, {
      method: 'POST',
      url: `/v1/posts/${post.id}/schedule`,
      payload: { scheduledAt: future },
    });
    expect(scheduled.statusCode).toBe(200);
    expect(scheduled.json()).toMatchObject({ status: 'scheduled', scheduledAt: future });

    // Not due yet: the scheduler leaves it alone.
    await runCron('publishing.scheduler');
    expect((await getPost(post.id)).status).toBe('scheduled');
    expect(fbPublish).not.toHaveBeenCalled();

    // Its time comes: the next scheduler tick publishes it.
    await updatePostRow(db.write, post.id, { scheduledAt: new Date(Date.now() - 1_000) });
    await runCron('publishing.scheduler');
    const done = await getPost(post.id);
    expect(done.status).toBe('published');
    expect(done.targets[0]).toMatchObject({ status: 'published', externalPostId: 'fb_1' });
    expect(fbPublish).toHaveBeenCalledTimes(1);

    // A second tick does not publish it again.
    await runCron('publishing.scheduler');
    expect(fbPublish).toHaveBeenCalledTimes(1);
  });

  it('cancels a scheduled post back to draft and the scheduler ignores it', async () => {
    const channel = await seedChannel('facebook');
    const post = await createPost({ body: 'maybe', targets: [channel] });
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await call(t, owner, {
      method: 'POST',
      url: `/v1/posts/${post.id}/schedule`,
      payload: { scheduledAt: future },
    });

    const cancel = await call(t, owner, { method: 'POST', url: `/v1/posts/${post.id}/cancel` });
    expect(cancel.statusCode).toBe(200);
    const draft = cancel.json() as PostView;
    expect(draft.status).toBe('draft');
    // Cancelling drops the slot too.
    expect(draft.scheduledAt).toBeUndefined();

    // Only `scheduled` posts are due: a draft with a stale time is never picked up.
    await updatePostRow(db.write, post.id, { scheduledAt: new Date(Date.now() - 1_000) });
    await runCron('publishing.scheduler');
    expect((await getPost(post.id)).status).toBe('draft');
    expect(fbPublish).not.toHaveBeenCalled();

    const again = await call(t, owner, { method: 'POST', url: `/v1/posts/${post.id}/cancel` });
    expect(again.statusCode).toBe(409);
  });

  it('turns a scheduled post into a draft when its time is cleared and re-validates edits', async () => {
    const channel = await seedChannel('facebook');
    const post = await createPost({ body: 'edit me', targets: [channel] });
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await call(t, owner, {
      method: 'POST',
      url: `/v1/posts/${post.id}/schedule`,
      payload: { scheduledAt: future },
    });

    const invalid = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/posts/${post.id}`,
      payload: { targets: [] },
    });
    expect(invalid.statusCode).toBe(422);
    expect((invalid.json() as Problem).code).toBe('post_invalid');

    const cleared = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/posts/${post.id}`,
      payload: { scheduledAt: null },
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json()).toMatchObject({ status: 'draft' });
  });

  // --- Delete ------------------------------------------------------------------------

  it('deletes a published post and removes it from the remote networks', async () => {
    const channel = await seedChannel('facebook');
    const post = await createPost({ body: 'bye', targets: [channel] });
    const published = await call(t, owner, { method: 'POST', url: `/v1/posts/${post.id}/publish` });
    expect(published.statusCode).toBe(200);
    const externalPostId = (published.json() as PostView).targets[0]?.externalPostId;
    expect(externalPostId).toBe('fb_1');

    const res = await call(t, owner, { method: 'DELETE', url: `/v1/posts/${post.id}` });
    expect(res.statusCode).toBe(204);
    expect(fbDelete).toHaveBeenCalledTimes(1);
    const [channelRecord, remoteId] = fbDelete.mock.calls[0] as [{ id: string }, string];
    expect(channelRecord.id).toBe(channel);
    expect(remoteId).toBe(externalPostId);

    expect((await call(t, owner, { url: `/v1/posts/${post.id}` })).statusCode).toBe(404);
  });

  it('refuses to delete a post while it is publishing', async () => {
    const channel = await seedChannel('facebook');
    const post = await createPost({ body: 'in flight', targets: [channel] });
    t.queue.hold = true;
    try {
      const res = await call(t, owner, { method: 'POST', url: `/v1/posts/${post.id}/publish` });
      expect(res.statusCode).toBe(200);
      expect((res.json() as PostView).status).toBe('publishing');
      expect(fbPublish).not.toHaveBeenCalled();

      const del = await call(t, owner, { method: 'DELETE', url: `/v1/posts/${post.id}` });
      expect(del.statusCode).toBe(409);
      expect((del.json() as Problem).code).toBe('post_status_conflict');
    } finally {
      t.queue.hold = false;
    }
    await t.queue.drain();
    expect(fbPublish).toHaveBeenCalledTimes(1);
    expect((await getPost(post.id)).status).toBe('published');
  });

  // --- Insights ----------------------------------------------------------------------

  it('refreshes insights of published targets on the insights cron', async () => {
    const channel = await seedChannel('facebook');
    const post = await createPost({ body: 'metrics', targets: [channel] });
    await call(t, owner, { method: 'POST', url: `/v1/posts/${post.id}/publish` });

    await runCron('publishing.insights');
    const refreshed = await getPost(post.id);
    expect(refreshed.targets[0]?.insights).toEqual({ impressions: 10, reach: 5 });
    expect(refreshed.targets[0]?.insightsFetchedAt).toBeTruthy();
    expect(fbInsights).toHaveBeenCalledWith(expect.objectContaining({ id: channel }), 'fb_1');
  });
});
