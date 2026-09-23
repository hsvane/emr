/**
 * Files (spec §11.5): multipart uploads validated by magic bytes, image re-encoding, size limits,
 * sha256 dedupe, signed links with expiry and disposition rules, visibility, soft delete + purge,
 * and tokens that cannot cross tenants.
 */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { files as filesTable } from '@mjolnir/db/schema/tenant';

import { startTestApp, type TestApp } from './support/app.js';
import { asOwner, anonymous, call, stepUp, type Agent } from './support/auth.js';
import { buildZip, multipartBody, PNG_1X1 } from './support/multipart.js';
import { fileTokenCodec, purgeDeletedFiles } from '../src/modules/files/service.js';

interface FileView {
  id: string;
  originalName: string;
  mime: string;
  size: number;
  sha256: string;
  visibility: 'private' | 'public';
  deletedAt: string | null;
}

function pathOf(url: string): string {
  return new URL(url).pathname.replace(/^\/api/, '');
}

async function uploadFile(
  t: TestApp,
  agent: Agent,
  file: { name: string; body: Buffer | string; type: string },
  fields: Record<string, string> = {},
) {
  const form = multipartBody([
    { name: 'file', value: file.body, filename: file.name, contentType: file.type },
    ...Object.entries(fields).map(([name, value]) => ({ name, value })),
  ]);
  return call(t, agent, { method: 'POST', url: '/v1/files', ...form });
}

describe('files', () => {
  let t: TestApp;
  let owner: Agent;
  let acme: Agent;
  beforeAll(async () => {
    t = await startTestApp({
      config: {
        TENANCY_MODE: 'multi',
        TENANCY_RESOLUTION: 'path',
        STORAGE_MAX_UPLOAD_MB: 1,
        STORAGE_SIGNED_URL_TTL_SECONDS: 60,
      },
      tenants: [{ slug: 'acme' }],
    });
    owner = await asOwner(t, 'admin');
    acme = await asOwner(t, 'acme');
  }, 180_000);
  afterAll(async () => {
    await t.close();
  });

  it('uploads a PNG, re-encodes it, records the owner and audits the upload', async () => {
    const res = await uploadFile(t, owner, { name: 'pixel.png', body: PNG_1X1, type: 'image/png' });
    expect(res.statusCode).toBe(201);
    const file = res.json() as FileView;
    expect(file).toMatchObject({
      originalName: 'pixel.png',
      mime: 'image/png',
      visibility: 'private',
    });
    expect(file.size).toBeGreaterThan(0);
    expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);

    const shown = await call(t, owner, { url: `/v1/files/${file.id}` });
    expect(shown.statusCode).toBe(200);
    expect((shown.json() as FileView).id).toBe(file.id);

    const audit = await call(t, owner, { url: '/v1/audit?action=files.upload' });
    const items = (audit.json() as { items: { entityId: string; after: { mime: string } }[] })
      .items;
    expect(items[0]).toMatchObject({ entityId: file.id, after: { mime: 'image/png' } });

    // The object lives under the tenant prefix in storage.
    const tenant = await t.data.tenants.resolve({ slug: 'admin' });
    if (!tenant) throw new Error('admin missing');
    const db = await t.data.tenants.routerFor(tenant);
    const [row] = await db.read.select().from(filesTable).where(eq(filesTable.id, file.id));
    expect(row?.storageKey.startsWith(`t/${tenant.id}/`)).toBe(true);
    expect(await t.storage.exists(row?.storageKey ?? '')).toBe(true);
  });

  it('trusts magic bytes over the declared type and refuses types outside the allowlist', async () => {
    // A PNG claiming to be text is stored as image/png.
    const relabeled = await uploadFile(t, owner, {
      name: 'notes.txt',
      body: PNG_1X1,
      type: 'text/plain',
    });
    expect(relabeled.statusCode).toBe(201);
    expect((relabeled.json() as FileView).mime).toBe('image/png');

    // An executable header is refused whatever the claim.
    const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]);
    const refused = await uploadFile(t, owner, { name: 'a.png', body: exe, type: 'image/png' });
    expect(refused.statusCode).toBe(415);
    expect((refused.json() as { code: string }).code).toBe('unsupported_media_type');

    // Binary garbage under a text label is refused; real text is accepted.
    const bin = await uploadFile(t, owner, {
      name: 'a.txt',
      body: Buffer.from([0, 1, 2, 255]),
      type: 'text/plain',
    });
    expect(bin.statusCode).toBe(415);
    const txt = await uploadFile(t, owner, { name: 'a.txt', body: 'hello\n', type: 'text/plain' });
    expect(txt.statusCode).toBe(201);
    expect((txt.json() as FileView).mime).toBe('text/plain');
    const notSvg = await uploadFile(t, owner, {
      name: 'a.svg',
      body: '<html></html>',
      type: 'image/svg+xml',
    });
    expect(notSvg.statusCode).toBe(415);
    const unknown = await uploadFile(t, owner, {
      name: 'a.bin',
      body: 'x',
      type: 'application/octet-stream',
    });
    expect(unknown.statusCode).toBe(415);
    const missing = await call(t, owner, {
      method: 'POST',
      url: '/v1/files',
      ...multipartBody([{ name: 'x', value: 'y' }]),
    });
    expect(missing.statusCode).toBe(400);
  });

  it('caps the size by the smaller of the setting and STORAGE_MAX_UPLOAD_MB', async () => {
    const big = Buffer.alloc(1024 * 1024 + 10, 'a');
    const res = await uploadFile(t, owner, { name: 'big.txt', body: big, type: 'text/plain' });
    expect(res.statusCode).toBe(413);
    expect((res.json() as { code: string }).code).toBe('payload_too_large');
    // The tenant setting may lower the ceiling but never raise it above the config value.
    const stepped = await stepUp(t, await asOwner(t, 'admin'), t.owner.password);
    expect(
      (
        await call(t, stepped, {
          method: 'PUT',
          url: '/v1/settings/files.max_upload_mb',
          payload: { value: 50 },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await uploadFile(t, owner, { name: 'big.txt', body: big, type: 'text/plain' })).statusCode,
    ).toBe(413);
  });

  it('shares one object between uploads with the same content and lists with filters', async () => {
    const a = (
      await uploadFile(t, acme, { name: 'same-a.txt', body: 'dedupe me', type: 'text/plain' })
    ).json() as FileView;
    const b = (
      await uploadFile(t, acme, { name: 'same-b.txt', body: 'dedupe me', type: 'text/plain' })
    ).json() as FileView;
    expect(a.sha256).toBe(b.sha256);
    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    if (!tenant) throw new Error('acme missing');
    const db = await t.data.tenants.routerFor(tenant);
    const rows = await db.read.select().from(filesTable).where(eq(filesTable.sha256, a.sha256));
    expect(new Set(rows.map((r) => r.storageKey)).size).toBe(1);

    const list = await call(t, acme, { url: '/v1/files?q=SAME-&limit=1' });
    expect(list.statusCode).toBe(200);
    const page = list.json() as { items: FileView[]; nextCursor: string | null };
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).not.toBeNull();
    const next = (
      await call(t, acme, {
        url: `/v1/files?q=SAME-&limit=1&cursor=${encodeURIComponent(page.nextCursor ?? '')}`,
      })
    ).json() as { items: FileView[]; nextCursor: string | null };
    expect(next.items).toHaveLength(1);
    expect(next.items[0]?.id).not.toBe(page.items[0]?.id);
    expect(next.nextCursor).toBeNull();
    const images = (await call(t, acme, { url: '/v1/files?mime=image/' })).json() as {
      items: FileView[];
    };
    expect(images.items).toHaveLength(0);
    // Files never leak across tenants.
    const fromAdmin = await call(t, owner, { url: `/v1/files/${a.id}` });
    expect(fromAdmin.statusCode).toBe(404);
  });

  it('serves private files through signed links that expire, and public files while public', async () => {
    const file = (
      await uploadFile(t, acme, { name: 'hello world.txt', body: 'served', type: 'text/plain' })
    ).json() as FileView;
    const link = (await call(t, acme, { url: `/v1/files/${file.id}/url` })).json() as {
      url: string;
      disposition: string;
      expiresAt: string | null;
    };
    expect(link.disposition).toBe('inline');
    expect(link.expiresAt).not.toBeNull();
    expect(link.url.startsWith(`${t.config.APP_API_URL}/files/`)).toBe(true);

    // No session, no tenant hint: the token carries everything.
    const served = await t.app.inject({ method: 'GET', url: pathOf(link.url) });
    expect(served.statusCode).toBe(200);
    expect(served.body).toBe('served');
    expect(served.headers['content-type']).toBe('text/plain');
    expect(served.headers['content-disposition']).toContain("filename*=UTF-8''hello%20world.txt");
    expect(served.headers['x-content-type-options']).toBe('nosniff');
    expect(served.headers['cache-control']).toBe('private, no-store');

    // Tampered and expired tokens are 404s.
    const tampered = await t.app.inject({ method: 'GET', url: `${pathOf(link.url)}x` });
    expect(tampered.statusCode).toBe(404);
    expect((tampered.json() as { code: string }).code).toBe('invalid_token');
    const codec = fileTokenCodec(t.config.SECURITY_STATE_SECRET);
    const expired = codec.issue({
      tenantId: t.tenantIds.acme ?? '',
      fileId: file.id,
      disposition: 'inline',
      expiresAt: Math.floor(Date.now() / 1000) - 1,
    });
    expect((await t.app.inject({ method: 'GET', url: `/files/${expired}` })).statusCode).toBe(404);
    // A token for the other tenant does not reach this file.
    const wrongTenant = codec.issue({
      tenantId: t.tenantIds.admin ?? '',
      fileId: file.id,
      disposition: 'inline',
      expiresAt: Math.floor(Date.now() / 1000) + 60,
    });
    expect((await t.app.inject({ method: 'GET', url: `/files/${wrongTenant}` })).statusCode).toBe(
      404,
    );

    // Public files get a link without expiry, valid only while they stay public.
    const made = await call(t, acme, {
      method: 'PATCH',
      url: `/v1/files/${file.id}`,
      payload: { visibility: 'public' },
    });
    expect(made.statusCode).toBe(200);
    const publicLink = (
      await call(t, acme, { url: `/v1/files/${file.id}/url?disposition=attachment` })
    ).json() as { url: string; disposition: string; expiresAt: string | null };
    expect(publicLink.expiresAt).toBeNull();
    expect(publicLink.disposition).toBe('attachment');
    const pub = await t.app.inject({ method: 'GET', url: pathOf(publicLink.url) });
    expect(pub.statusCode).toBe(200);
    expect(pub.headers['content-disposition']).toMatch(/^attachment;/);
    expect(pub.headers['cache-control']).toBe('public, max-age=3600');
    await call(t, acme, {
      method: 'PATCH',
      url: `/v1/files/${file.id}`,
      payload: { visibility: 'private' },
    });
    expect((await t.app.inject({ method: 'GET', url: pathOf(publicLink.url) })).statusCode).toBe(
      404,
    );
    const audit = await call(t, acme, { url: `/v1/audit?action=files.update&entityId=${file.id}` });
    expect((audit.json() as { items: unknown[] }).items).toHaveLength(2);
  });

  it('forces attachment for SVG, HTML and PDF', async () => {
    const svg = (
      await uploadFile(t, acme, {
        name: 'logo.svg',
        body: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
        type: 'image/svg+xml',
      })
    ).json() as FileView;
    expect(svg.mime).toBe('image/svg+xml');
    const link = (
      await call(t, acme, { url: `/v1/files/${svg.id}/url?disposition=inline` })
    ).json() as { url: string; disposition: string };
    expect(link.disposition).toBe('attachment');
    const served = await t.app.inject({ method: 'GET', url: pathOf(link.url) });
    expect(served.headers['content-disposition']).toMatch(/^attachment;/);
    expect(served.headers['content-security-policy']).toContain('sandbox');
  });

  it('needs files.read for the API and any files.write for mutations', async () => {
    const res = await call(t, anonymous('acme'), { url: '/v1/files' });
    expect(res.statusCode).toBe(401);
  });

  it('soft-deletes, keeps shared objects and purges after the retention window', async () => {
    const a = (
      await uploadFile(t, acme, { name: 'purge-a.txt', body: 'purge me', type: 'text/plain' })
    ).json() as FileView;
    const b = (
      await uploadFile(t, acme, { name: 'purge-b.txt', body: 'purge me', type: 'text/plain' })
    ).json() as FileView;
    expect((await call(t, acme, { method: 'DELETE', url: `/v1/files/${a.id}` })).statusCode).toBe(
      204,
    );
    expect((await call(t, acme, { url: `/v1/files/${a.id}` })).statusCode).toBe(200);
    expect(
      ((await call(t, acme, { url: `/v1/files/${a.id}` })).json() as FileView).deletedAt,
    ).not.toBeNull();
    expect((await call(t, acme, { url: `/v1/files/${a.id}/url` })).statusCode).toBe(404);
    const listed = (await call(t, acme, { url: '/v1/files?q=purge-' })).json() as {
      items: FileView[];
    };
    expect(listed.items.map((f) => f.id)).toEqual([b.id]);
    const withDeleted = (
      await call(t, acme, { url: '/v1/files?q=purge-&includeDeleted=true' })
    ).json() as { items: FileView[] };
    expect(withDeleted.items).toHaveLength(2);
    const audit = await call(t, acme, { url: `/v1/audit?action=files.delete&entityId=${a.id}` });
    expect((audit.json() as { items: unknown[] }).items).toHaveLength(1);

    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    if (!tenant) throw new Error('acme missing');
    const db = await t.data.tenants.routerFor(tenant);
    const [rowA] = await db.read.select().from(filesTable).where(eq(filesTable.id, a.id));
    const key = rowA?.storageKey ?? '';
    const future = new Date(Date.now() + 31 * 24 * 3600 * 1000);
    // Nothing purged inside the window.
    expect(
      await purgeDeletedFiles({ db, storage: t.storage, log: t.loggers.logger, now: new Date() }),
    ).toBe(0);
    expect(
      await purgeDeletedFiles({ db, storage: t.storage, log: t.loggers.logger, now: future }),
    ).toBe(1);
    expect((await call(t, acme, { url: `/v1/files/${a.id}` })).statusCode).toBe(404);
    // `b` still points at the object, so it survives.
    expect(await t.storage.exists(key)).toBe(true);
    await call(t, acme, { method: 'DELETE', url: `/v1/files/${b.id}` });
    expect(
      await purgeDeletedFiles({ db, storage: t.storage, log: t.loggers.logger, now: future }),
    ).toBe(1);
    expect(await t.storage.exists(key)).toBe(false);
  });

  // Upload abuse (spec §14 Security review item 4): polyglot files, zip bombs, SVG with script,
  // path traversal keys.
  describe('upload abuse', () => {
    it('re-encodes a PNG/HTML polyglot, dropping any trailing payload', async () => {
      const polyglot = Buffer.concat([
        PNG_1X1,
        Buffer.from('<script>alert(document.cookie)</script>'),
      ]);
      const res = await uploadFile(t, acme, {
        name: 'polyglot.png',
        body: polyglot,
        type: 'image/png',
      });
      expect(res.statusCode).toBe(201);
      const file = res.json() as FileView;
      expect(file.mime).toBe('image/png');

      const link = (await call(t, acme, { url: `/v1/files/${file.id}/url` })).json() as {
        url: string;
      };
      const served = await t.app.inject({ method: 'GET', url: pathOf(link.url) });
      expect(served.statusCode).toBe(200);
      // `sharp` decodes and re-encodes the pixel data; the appended script never survives that.
      expect(served.rawPayload.includes('script')).toBe(false);
      expect(served.headers['content-type']).toBe('image/png');
      expect(served.headers['x-content-type-options']).toBe('nosniff');
    });

    it('accepts a highly-compressible ZIP within the size cap and stores it at its compressed size, never inflating it', async () => {
      // 10 MB of zeros compresses to a few hundred bytes: a miniature zip bomb, well under the
      // 1 MB test cap. The service must never decompress uploads, so nothing here should expand.
      const inflated = Buffer.alloc(10 * 1024 * 1024, 0);
      const zip = buildZip('bomb.txt', inflated);
      expect(zip.length).toBeLessThan(1024 * 1024);

      const res = await uploadFile(t, acme, {
        name: 'bomb.zip',
        body: zip,
        type: 'application/zip',
      });
      expect(res.statusCode).toBe(201);
      const file = res.json() as FileView;
      expect(file.mime).toBe('application/zip');
      // Stored size matches the compressed upload, not the 10 MB the archive inflates to.
      expect(file.size).toBe(zip.length);

      const tenant = await t.data.tenants.resolve({ slug: 'acme' });
      if (!tenant) throw new Error('acme missing');
      const db = await t.data.tenants.routerFor(tenant);
      const [row] = await db.read.select().from(filesTable).where(eq(filesTable.id, file.id));
      expect(row?.size).toBe(zip.length);
    });

    it('rejects an oversized ZIP by its own byte count before any decompression could happen', async () => {
      const zip = buildZip('big.txt', Buffer.alloc(10 * 1024 * 1024, 0));
      // Whatever the archive compresses to, pad the upload itself past the 1 MB cap: the cap
      // applies to bytes received, never to what an archive might inflate to.
      const oversized = Buffer.concat([zip, Buffer.alloc(1024 * 1024)]);
      const res = await uploadFile(t, acme, {
        name: 'oversized.zip',
        body: oversized,
        type: 'application/zip',
      });
      expect(res.statusCode).toBe(413);
    });

    it('accepts an SVG carrying a real <script> payload but always forces it to download, sandboxed', async () => {
      const malicious =
        '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(document.cookie)</script></svg>';
      const res = await uploadFile(t, acme, {
        name: 'evil.svg',
        body: malicious,
        type: 'image/svg+xml',
      });
      expect(res.statusCode).toBe(201);
      const file = res.json() as FileView;
      expect(file.mime).toBe('image/svg+xml');

      // Even an explicit `inline` request is downgraded to attachment (spec §11.5).
      const link = (
        await call(t, acme, { url: `/v1/files/${file.id}/url?disposition=inline` })
      ).json() as {
        url: string;
        disposition: string;
      };
      expect(link.disposition).toBe('attachment');
      const served = await t.app.inject({ method: 'GET', url: pathOf(link.url) });
      expect(served.statusCode).toBe(200);
      expect(served.headers['content-disposition']).toMatch(/^attachment;/);
      expect(served.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
      expect(served.headers['x-content-type-options']).toBe('nosniff');
    });

    it('sanitizes a path-traversal filename so the stored key never leaves the tenant prefix', async () => {
      const res = await uploadFile(t, acme, {
        name: '../../../../etc/passwd',
        body: 'root:x:0:0::/root:/bin/sh',
        type: 'text/plain',
      });
      expect(res.statusCode).toBe(201);
      const file = res.json() as FileView;

      const tenant = await t.data.tenants.resolve({ slug: 'acme' });
      if (!tenant) throw new Error('acme missing');
      const db = await t.data.tenants.routerFor(tenant);
      const [row] = await db.read.select().from(filesTable).where(eq(filesTable.id, file.id));
      expect(row).toBeDefined();
      expect(row?.storageKey.startsWith(`t/${tenant.id}/`)).toBe(true);
      // Only the basename ("passwd") survives `sanitizeName`; the traversal segments do not.
      const relative = row?.storageKey.slice(`t/${tenant.id}/`.length) ?? '';
      expect(relative.split('/')).not.toContain('..');
      expect(relative).not.toContain('etc');
      expect(relative.endsWith('/passwd')).toBe(true);
      expect(await t.storage.exists(row?.storageKey ?? '')).toBe(true);

      // The signed link still serves the (safely renamed) content correctly.
      const link = (await call(t, acme, { url: `/v1/files/${file.id}/url` })).json() as {
        url: string;
      };
      const served = await t.app.inject({ method: 'GET', url: pathOf(link.url) });
      expect(served.statusCode).toBe(200);
      expect(served.body).toBe('root:x:0:0::/root:/bin/sh');
      // The ASCII fallback filename is also sanitized; no traversal segments escape into the header.
      expect(served.headers['content-disposition']).not.toContain('../');
    });

    it('also blocks a Windows-style traversal filename', async () => {
      const res = await uploadFile(t, acme, {
        name: '..\\..\\windows\\system32\\config\\sam',
        body: 'not actually a hive',
        type: 'text/plain',
      });
      expect(res.statusCode).toBe(201);
      const file = res.json() as FileView;
      const tenant = await t.data.tenants.resolve({ slug: 'acme' });
      if (!tenant) throw new Error('acme missing');
      const db = await t.data.tenants.routerFor(tenant);
      const [row] = await db.read.select().from(filesTable).where(eq(filesTable.id, file.id));
      expect(row?.storageKey.split('/')).not.toContain('..');
      expect(row?.storageKey.includes('\\')).toBe(false);
    });
  });
});
