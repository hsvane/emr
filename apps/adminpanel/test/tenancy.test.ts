import { describe, expect, it } from 'vitest';

import {
  isTenantSlug,
  resolveTenantLocation,
  rootRedirect,
  type TenantLocationInput,
} from '@/lib/tenancy';

const base: Omit<TenantLocationInput, 'mode' | 'resolution'> = {
  pathPrefix: '/site',
  adminSubdomain: 'admin',
  baseDomain: 'example.com',
  hostname: 'example.com',
  pathname: '/',
};

describe('isTenantSlug', () => {
  it('accepts lowercase alphanumerics and inner dashes', () => {
    expect(isTenantSlug('acme')).toBe(true);
    expect(isTenantSlug('acme-2')).toBe(true);
    expect(isTenantSlug('a')).toBe(true);
    expect(isTenantSlug('-acme')).toBe(false);
    expect(isTenantSlug('acme-')).toBe(false);
    expect(isTenantSlug('Acme')).toBe(false);
    expect(isTenantSlug('a'.repeat(64))).toBe(false);
  });
});

describe('resolveTenantLocation', () => {
  it('single mode always resolves the admin tenant at the root', () => {
    expect(
      resolveTenantLocation({
        ...base,
        mode: 'single',
        resolution: 'path',
        pathname: '/site/acme',
      }),
    ).toEqual({ slug: 'admin', basename: '/', source: 'single' });
  });

  describe('multi + subdomain', () => {
    const input: TenantLocationInput = { ...base, mode: 'multi', resolution: 'subdomain' };

    it('takes the slug from the first hostname label', () => {
      expect(resolveTenantLocation({ ...input, hostname: 'acme.example.com' })).toEqual({
        slug: 'acme',
        basename: '/',
        source: 'subdomain',
      });
    });

    it('maps the admin subdomain to the system tenant', () => {
      expect(resolveTenantLocation({ ...input, hostname: 'admin.example.com' })).toMatchObject({
        slug: 'admin',
        basename: '/',
      });
    });

    it('ignores hostname case', () => {
      expect(resolveTenantLocation({ ...input, hostname: 'Acme.Example.com' }).slug).toBe('acme');
    });

    it('rejects hosts outside the base domain, nested labels and invalid slugs', () => {
      expect(resolveTenantLocation({ ...input, hostname: 'acme.other.com' }).source).toBe('none');
      expect(resolveTenantLocation({ ...input, hostname: 'a.b.example.com' }).source).toBe('none');
      expect(resolveTenantLocation({ ...input, hostname: 'example.com' }).source).toBe('none');
      expect(resolveTenantLocation({ ...input, hostname: 'acme_1.example.com' }).source).toBe(
        'none',
      );
    });
  });

  describe('multi + path', () => {
    const input: TenantLocationInput = { ...base, mode: 'multi', resolution: 'path' };

    it('serves the system tenant under /admin', () => {
      expect(resolveTenantLocation({ ...input, pathname: '/admin/users' })).toEqual({
        slug: 'admin',
        basename: '/admin',
        source: 'path',
      });
    });

    it('takes the slug after the prefix', () => {
      expect(resolveTenantLocation({ ...input, pathname: '/site/acme/users/1' })).toEqual({
        slug: 'acme',
        basename: '/site/acme',
        source: 'path',
      });
    });

    it('rejects a missing prefix, a missing slug or an invalid slug', () => {
      expect(resolveTenantLocation({ ...input, pathname: '/' }).source).toBe('none');
      expect(resolveTenantLocation({ ...input, pathname: '/site' }).source).toBe('none');
      expect(resolveTenantLocation({ ...input, pathname: '/other/acme' }).source).toBe('none');
      expect(resolveTenantLocation({ ...input, pathname: '/site/-acme' }).source).toBe('none');
    });

    it('works with an empty prefix', () => {
      expect(resolveTenantLocation({ ...input, pathPrefix: '', pathname: '/acme' })).toEqual({
        slug: 'acme',
        basename: '/acme',
        source: 'path',
      });
    });
  });

  describe('multi + both', () => {
    const input: TenantLocationInput = { ...base, mode: 'multi', resolution: 'both' };

    it('prefers the subdomain', () => {
      expect(
        resolveTenantLocation({ ...input, hostname: 'acme.example.com', pathname: '/site/other' }),
      ).toMatchObject({ slug: 'acme', source: 'subdomain' });
    });

    it('falls back to the path', () => {
      expect(resolveTenantLocation({ ...input, pathname: '/site/acme' })).toMatchObject({
        slug: 'acme',
        basename: '/site/acme',
        source: 'path',
      });
    });
  });
});

describe('rootRedirect', () => {
  it('sends the bare root of a path-resolved deployment to /admin', () => {
    expect(rootRedirect({ ...base, mode: 'multi', resolution: 'path' })).toBe('/admin');
    expect(rootRedirect({ ...base, mode: 'multi', resolution: 'both' })).toBe('/admin');
  });

  it('leaves every other location alone', () => {
    expect(rootRedirect({ ...base, mode: 'single', resolution: 'path' })).toBeUndefined();
    expect(rootRedirect({ ...base, mode: 'multi', resolution: 'subdomain' })).toBeUndefined();
    expect(
      rootRedirect({ ...base, mode: 'multi', resolution: 'path', pathname: '/nope' }),
    ).toBeUndefined();
    expect(
      rootRedirect({ ...base, mode: 'multi', resolution: 'path', pathname: '/site/acme' }),
    ).toBeUndefined();
  });
});
