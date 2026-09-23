/**
 * Tenant resolution and the request context (spec §6.3, §6.4) against an embedded Postgres, in
 * both tenancy modes and with every hint source. The routes under test are added by the test
 * itself: Stage 2 ships no tenant-scoped route besides `/v1/audit`.
 */
import { Type } from '@sinclair/typebox';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startTestApp, type TestApp } from './support/app.js';
import { anonymous, asOwner, call, type Agent } from './support/auth.js';
import { errorResponses } from '../src/lib/schemas.js';
import { tenantHint } from '../src/plugins/ctx.js';

const WhoAmI = Type.Object({
  tenantSlug: Type.String(),
  tenantId: Type.String(),
  locale: Type.String(),
  principal: Type.String(),
  database: Type.String(),
});

/**
 * MariaDB test databases are suffixed with a UUIDv7 (`support/app.ts`) to avoid collisions on a
 * shared live server; Postgres test databases use the literal name.
 */
function expectedDb(base: string): string | ReturnType<typeof expect.stringMatching> {
  return process.env.DB_DRIVER === 'mariadb'
    ? expect.stringMatching(new RegExp(`^${base}_[0-9a-f-]+$`))
    : base;
}

const HINT_DEFAULTS = {
  resolution: 'both' as const,
  pathPrefix: '/site',
  baseDomain: 'example.test',
  adminSubdomain: 'admin',
  apiSubdomain: 'api',
  systemSlug: 'admin',
  apiKeyPrefix: 'mj',
};

async function extend(app: TestApp['app']): Promise<void> {
  app.get(
    '/v1/whoami',
    {
      config: { public: true },
      schema: { response: { 200: WhoAmI, ...errorResponses } },
    },
    async (request) => {
      const { ctx } = request;
      const row =
        process.env.DB_DRIVER === 'mariadb'
          ? (
              (await ctx.db.read.execute(sql`select database() as name`)) as unknown as [
                { name: string }[],
                unknown,
              ]
            )[0][0]
          : (
              (await ctx.db.read.execute(sql`select current_database() as name`)) as unknown as {
                rows: { name: string }[];
              }
            ).rows[0];
      return {
        tenantSlug: ctx.tenant.slug,
        tenantId: ctx.tenant.id,
        locale: ctx.locale,
        principal: ctx.principal.kind,
        database: row?.name ?? '',
      };
    },
  );
  app.get(
    '/platform/whoami',
    {
      config: { public: true },
      schema: { response: { 200: WhoAmI, ...errorResponses } },
    },
    async (request) => ({
      tenantSlug: request.ctx.tenant.slug,
      tenantId: request.ctx.tenant.id,
      locale: request.ctx.locale,
      principal: request.ctx.principal.kind,
      database: '',
    }),
  );
}

describe('tenantHint (spec §6.3)', () => {
  it('prefers the X-Tenant header and normalizes it', () => {
    expect(tenantHint({ ...HINT_DEFAULTS, headers: { 'x-tenant': ' Acme ' } })).toEqual({
      slug: 'acme',
      source: 'header',
    });
  });

  it('reads the path prefix of the panel from Referer', () => {
    const headers = { referer: 'https://example.test/site/acme/users?x=1' };
    expect(tenantHint({ ...HINT_DEFAULTS, headers })).toEqual({ slug: 'acme', source: 'path' });
    expect(tenantHint({ ...HINT_DEFAULTS, headers, resolution: 'subdomain' })).toBeNull();
    expect(
      tenantHint({ ...HINT_DEFAULTS, headers: { referer: 'https://example.test/other/acme' } }),
    ).toBeNull();
  });

  it('reads the subdomain of Origin, then Host, under the base domain', () => {
    expect(
      tenantHint({ ...HINT_DEFAULTS, headers: { origin: 'https://acme.example.test' } }),
    ).toEqual({
      slug: 'acme',
      source: 'subdomain',
    });
    expect(tenantHint({ ...HINT_DEFAULTS, headers: { host: 'acme.example.test:3000' } })).toEqual({
      slug: 'acme',
      source: 'subdomain',
    });
    expect(tenantHint({ ...HINT_DEFAULTS, headers: { host: 'admin.example.test' } })).toEqual({
      slug: 'admin',
      source: 'subdomain',
    });
    expect(tenantHint({ ...HINT_DEFAULTS, headers: { host: 'api.example.test' } })).toBeNull();
    expect(tenantHint({ ...HINT_DEFAULTS, headers: { host: 'a.b.example.test' } })).toBeNull();
    expect(tenantHint({ ...HINT_DEFAULTS, headers: { host: 'example.test' } })).toBeNull();
    expect(
      tenantHint({ ...HINT_DEFAULTS, headers: { host: 'acme.example.test' }, resolution: 'path' }),
    ).toBeNull();
  });
});

describe('request context in single mode', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startTestApp({ config: { TENANCY_MODE: 'single' }, extend });
  }, 120_000);
  afterAll(async () => {
    await t.close();
  });

  it('resolves the system tenant without a hint', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/v1/whoami' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      tenantSlug: 'admin',
      tenantId: t.tenantIds.admin,
      locale: 'en',
      principal: 'anonymous',
      database: expectedDb('system'),
    });
  });

  it('negotiates the locale from Accept-Language within the supported set', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/v1/whoami',
      headers: { 'accept-language': 'fr-FR, es;q=0.8, en;q=0.5' },
    });
    expect(res.json().locale).toBe('es');
  });

  it('falls back to the tenant default locale, then lets the user locale win (spec §15.1)', async () => {
    const owner = await asOwner(t, 'admin');
    const put = await call(t, owner, {
      method: 'PUT',
      url: '/v1/settings/general.default_locale',
      payload: { value: 'es' },
    });
    expect(put.statusCode).toBe(200);
    const whoami = async (agent: Agent, acceptLanguage?: string) =>
      (
        await call(t, agent, {
          url: '/v1/whoami',
          ...(acceptLanguage ? { headers: { 'accept-language': acceptLanguage } } : {}),
        })
      ).json().locale as string;
    // No header, or nothing supported in it: the tenant default.
    expect(await whoami(anonymous())).toBe('es');
    expect(await whoami(anonymous(), 'fr-FR, de;q=0.8')).toBe('es');
    // The panel sends its active locale; it outranks the tenant default.
    expect(await whoami(anonymous(), 'en')).toBe('en');
    // A saved user locale outranks both.
    const profile = await call(t, owner, {
      method: 'PATCH',
      url: '/auth/me',
      payload: { locale: 'en' },
    });
    expect(profile.statusCode).toBe(200);
    expect(await whoami(owner, 'es')).toBe('en');
    // The anonymous error title follows the same chain.
    const problem = await call(t, anonymous(), { url: '/v1/users' });
    expect(problem.statusCode).toBe(401);
    expect(problem.json().title).toBe('Autenticación necesaria');
    await call(t, owner, { method: 'PATCH', url: '/auth/me', payload: { locale: null } });
    await call(t, owner, {
      method: 'PUT',
      url: '/v1/settings/general.default_locale',
      payload: { value: 'en' },
    });
  });

  it('rejects a foreign hint with 404 tenant_not_found', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/v1/whoami',
      headers: { 'x-tenant': 'acme' },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'tenant_not_found', title: 'Tenant not found' });
  });

  it('serves /platform/* for the system tenant', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/platform/whoami' });
    expect(res.statusCode).toBe(200);
    expect(res.json().tenantSlug).toBe('admin');
  });

  it('reports the database in /health/ready', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
    // Not an exact array: a `redis` entry joins `dependencies` too when REDIS_URL is set in the
    // environment running this suite (spec §17.3's health check is backend-aware, Stage 9).
    expect(body.dependencies).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'db', status: 'ok' })]),
    );
    const db = body.dependencies.find((d: { name: string }) => d.name === 'db');
    expect(typeof db.latencyMs).toBe('number');
  });

  it('tags request log lines with the tenant', async () => {
    t.logs.lines.length = 0;
    await t.app.inject({ method: 'GET', url: '/v1/whoami' });
    const line = t.logs.lines.find((entry) => entry.msg === 'request completed');
    expect(line).toMatchObject({ tenantId: t.tenantIds.admin, tenantSlug: 'admin' });
  });
});

describe('request context in multi mode', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startTestApp({
      config: {
        TENANCY_MODE: 'multi',
        TENANCY_RESOLUTION: 'both',
        APP_BASE_DOMAIN: 'example.test',
      },
      tenants: [
        { slug: 'acme', defaultLocale: 'es' },
        { slug: 'beta' },
        { slug: 'frozen', status: 'suspended' },
        { slug: 'fresh', status: 'provisioning' },
      ],
      extend,
    });
  }, 180_000);
  afterAll(async () => {
    await t.close();
  });

  it('requires a hint', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/v1/whoami' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'tenant_not_found', detail: 'tenant hint missing' });
  });

  it('resolves by header, path (Referer) and subdomain to the tenant database', async () => {
    const byHeader = await t.app.inject({
      method: 'GET',
      url: '/v1/whoami',
      headers: { 'x-tenant': 'acme' },
    });
    expect(byHeader.statusCode).toBe(200);
    expect(byHeader.json()).toMatchObject({
      tenantSlug: 'acme',
      tenantId: t.tenantIds.acme,
      locale: 'es',
      database: expectedDb('tenant_acme'),
    });

    const byPath = await t.app.inject({
      method: 'GET',
      url: '/v1/whoami',
      headers: { referer: 'http://example.test/site/beta/' },
    });
    expect(byPath.json()).toMatchObject({
      tenantSlug: 'beta',
      database: expectedDb('tenant_beta'),
    });

    const bySubdomain = await t.app.inject({
      method: 'GET',
      url: '/v1/whoami',
      headers: { host: 'beta.example.test' },
    });
    expect(bySubdomain.json()).toMatchObject({
      tenantSlug: 'beta',
      database: expectedDb('tenant_beta'),
    });

    const admin = await t.app.inject({
      method: 'GET',
      url: '/v1/whoami',
      headers: { host: 'admin.example.test' },
    });
    expect(admin.json()).toMatchObject({ tenantSlug: 'admin', database: expectedDb('system') });
  });

  it('answers 404 for unknown or malformed slugs', async () => {
    for (const slug of ['nope', 'Bad_Slug', '-x', 'a'.repeat(70)]) {
      const res = await t.app.inject({
        method: 'GET',
        url: '/v1/whoami',
        headers: { 'x-tenant': slug },
      });
      expect(res.statusCode, slug).toBe(404);
      expect(res.json().code).toBe('tenant_not_found');
    }
  });

  it('answers 423 for suspended and 503 for provisioning tenants', async () => {
    const suspended = await t.app.inject({
      method: 'GET',
      url: '/v1/whoami',
      headers: { 'x-tenant': 'frozen' },
    });
    expect(suspended.statusCode).toBe(423);
    expect(suspended.json()).toMatchObject({ code: 'tenant_suspended', title: 'Tenant suspended' });

    const provisioning = await t.app.inject({
      method: 'GET',
      url: '/v1/whoami',
      headers: { 'x-tenant': 'fresh' },
    });
    expect(provisioning.statusCode).toBe(503);
    expect(provisioning.headers['retry-after']).toBe('30');
    expect(provisioning.json()).toMatchObject({
      code: 'tenant_unavailable',
      detail: 'provisioning',
    });
  });

  it('refuses /platform/* for a regular tenant with 403 tenant_mismatch', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/platform/whoami',
      headers: { 'x-tenant': 'acme' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('tenant_mismatch');

    const ok = await t.app.inject({
      method: 'GET',
      url: '/platform/whoami',
      headers: { 'x-tenant': 'admin' },
    });
    expect(ok.statusCode).toBe(200);
  });

  it('leaves /health/* and /public/* without a tenant', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/public/config' });
    expect(res.statusCode).toBe(200);
    const live = await t.app.inject({ method: 'GET', url: '/health/live' });
    expect(live.statusCode).toBe(200);
  });
});
