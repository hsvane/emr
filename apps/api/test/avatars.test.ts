/**
 * User avatars (spec §11.1): multipart upload restricted to raster images, re-encoded as a square
 * WebP into a private file, exposed as a signed `avatarUrl`; replacing or removing one
 * soft-deletes the previous file; `users.write` for anyone, `/auth/me/avatar` for oneself.
 */
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { files as filesTable, users as usersTable } from '@mjolnir/db/schema/tenant';

import { startTestApp, type TestApp } from './support/app.js';
import { asOwner, call, inviteAndAccept, login, type Agent } from './support/auth.js';
import { multipartBody, PNG_1X1 } from './support/multipart.js';

interface UserView {
  id: string;
  avatarUrl: string | null;
}

function pathOf(url: string): string {
  return new URL(url).pathname.replace(/^\/api/, '');
}

function avatarForm(body: Buffer | string, name = 'me.png', type = 'image/png') {
  return multipartBody([{ name: 'file', value: body, filename: name, contentType: type }]);
}

describe('avatars', () => {
  let t: TestApp;
  let owner: Agent;
  let ownerId: string;

  async function rowsOf(userId: string) {
    const tenant = await t.data.tenants.resolve({ slug: 'admin' });
    if (!tenant) throw new Error('admin missing');
    const db = await t.data.tenants.routerFor(tenant);
    const [user] = await db.read.select().from(usersTable).where(eq(usersTable.id, userId));
    return { db, user };
  }

  beforeAll(async () => {
    t = await startTestApp();
    owner = await asOwner(t);
    ownerId = ((await call(t, owner, { url: '/auth/me' })).json() as { user: UserView }).user.id;
  }, 180_000);
  afterAll(async () => {
    await t.close();
  });

  it('stores a square WebP, signs its URL and audits the change', async () => {
    const res = await call(t, owner, {
      method: 'PUT',
      url: `/v1/users/${ownerId}/avatar`,
      ...avatarForm(PNG_1X1),
    });
    expect(res.statusCode, res.body).toBe(200);
    const { avatarUrl } = res.json() as { avatarUrl: string };

    const served = await t.app.inject({ method: 'GET', url: pathOf(avatarUrl) });
    expect(served.statusCode).toBe(200);
    expect(served.headers['content-type']).toBe('image/webp');
    const meta = await sharp(served.rawPayload).metadata();
    expect([meta.width, meta.height]).toEqual([512, 512]);

    const shown = (await call(t, owner, { url: `/v1/users/${ownerId}` })).json() as UserView;
    expect(shown.avatarUrl).not.toBeNull();
    const listed = (await call(t, owner, { url: '/v1/users' })).json() as { items: UserView[] };
    expect(listed.items.find((u) => u.id === ownerId)?.avatarUrl).not.toBeNull();

    const audit = await call(t, owner, { url: '/v1/audit?action=users.avatar.update' });
    const [entry] = (audit.json() as { items: { entityId: string }[] }).items;
    expect(entry?.entityId).toBe(ownerId);
  });

  it('soft-deletes the previous file when the avatar is replaced or removed', async () => {
    await call(t, owner, {
      method: 'PUT',
      url: `/v1/users/${ownerId}/avatar`,
      ...avatarForm(PNG_1X1),
    });
    const first = (await rowsOf(ownerId)).user?.avatarFileId;
    const replaced = await call(t, owner, {
      method: 'PUT',
      url: `/v1/users/${ownerId}/avatar`,
      ...avatarForm(PNG_1X1),
    });
    expect(replaced.statusCode).toBe(200);
    const { db, user } = await rowsOf(ownerId);
    expect(user?.avatarFileId).not.toBe(first);
    const [old] = await db.read
      .select()
      .from(filesTable)
      .where(eq(filesTable.id, first ?? ''));
    expect(old?.deletedAt).not.toBeNull();

    const removed = await call(t, owner, { method: 'DELETE', url: `/v1/users/${ownerId}/avatar` });
    expect(removed.statusCode).toBe(204);
    const after = await rowsOf(ownerId);
    expect(after.user?.avatarFileId).toBeNull();
    const [gone] = await after.db.read
      .select()
      .from(filesTable)
      .where(eq(filesTable.id, user?.avatarFileId ?? ''));
    expect(gone?.deletedAt).not.toBeNull();
    const shown = (await call(t, owner, { url: `/v1/users/${ownerId}` })).json() as UserView;
    expect(shown.avatarUrl).toBeNull();
  });

  it('refuses anything but raster images', async () => {
    const svg = await call(t, owner, {
      method: 'PUT',
      url: `/v1/users/${ownerId}/avatar`,
      ...avatarForm('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'x.svg', 'image/svg+xml'),
    });
    expect(svg.statusCode).toBe(415);
    const text = await call(t, owner, {
      method: 'PUT',
      url: `/v1/users/${ownerId}/avatar`,
      ...avatarForm('hello', 'x.txt', 'text/plain'),
    });
    expect(text.statusCode).toBe(415);
    const missing = await call(t, owner, {
      method: 'PUT',
      url: `/v1/users/${'0'.repeat(8)}-0000-7000-8000-${'0'.repeat(12)}/avatar`,
      ...avatarForm(PNG_1X1),
    });
    expect(missing.statusCode).toBe(404);
  });

  it("lets any user manage their own avatar but not someone else's", async () => {
    const viewer = await inviteAndAccept(t, owner, {
      email: 'avatar-viewer@example.test',
      roleKey: 'viewer',
    });
    const agent = await login(t, { email: viewer.email, password: viewer.password });

    const other = await call(t, agent, {
      method: 'PUT',
      url: `/v1/users/${ownerId}/avatar`,
      ...avatarForm(PNG_1X1),
    });
    expect(other.statusCode).toBe(403);

    const own = await call(t, agent, {
      method: 'PUT',
      url: '/auth/me/avatar',
      ...avatarForm(PNG_1X1),
    });
    expect(own.statusCode, own.body).toBe(200);
    const me = (await call(t, agent, { url: '/auth/me' })).json() as { user: UserView };
    expect(me.user.avatarUrl).not.toBeNull();

    const removed = await call(t, agent, { method: 'DELETE', url: '/auth/me/avatar' });
    expect(removed.statusCode).toBe(204);
    const after = (await call(t, agent, { url: '/auth/me' })).json() as { user: UserView };
    expect(after.user.avatarUrl).toBeNull();
  });
});
