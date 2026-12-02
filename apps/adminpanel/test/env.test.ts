import { describe, expect, it } from 'vitest';

import { parseEnv } from '@/lib/env';

describe('parseEnv', () => {
  it('applies the defaults of mjolnir.config.example', () => {
    const env = parseEnv({ VITE_API_URL: 'http://localhost:5173/api/' }, '1.2.3');
    expect(env).toEqual({
      appName: 'Cleft Care EMR',
      apiUrl: 'http://localhost:5173/api',
      tenancy: {
        mode: 'single',
        resolution: 'path',
        pathPrefix: '/site',
        adminSubdomain: 'admin',
        baseDomain: 'localhost',
      },
      locales: { default: 'en', supported: ['en', 'es'] },
      release: '1.2.3',
    });
  });

  it('parses every key', () => {
    const env = parseEnv({
      VITE_API_URL: 'https://api.acme.com',
      VITE_TENANCY_MODE: 'multi',
      VITE_TENANCY_RESOLUTION: 'both',
      VITE_TENANCY_PATH_PREFIX: 'tenants/',
      VITE_TENANCY_ADMIN_SUBDOMAIN: 'panel',
      VITE_APP_BASE_DOMAIN: 'acme.com',
      VITE_DEFAULT_LOCALE: 'es',
      VITE_SUPPORTED_LOCALES: 'es, en',
    });
    expect(env.tenancy).toEqual({
      mode: 'multi',
      resolution: 'both',
      pathPrefix: '/tenants',
      adminSubdomain: 'panel',
      baseDomain: 'acme.com',
    });
    expect(env.locales).toEqual({ default: 'es', supported: ['es', 'en'] });
  });

  it('fails loudly when the generated .env is missing', () => {
    expect(() => parseEnv({})).toThrow(/VITE_API_URL/);
  });

  it('rejects unknown enum values and locales', () => {
    const ok = { VITE_API_URL: 'http://x' };
    expect(() => parseEnv({ ...ok, VITE_TENANCY_MODE: 'triple' })).toThrow(/VITE_TENANCY_MODE/);
    expect(() => parseEnv({ ...ok, VITE_TENANCY_RESOLUTION: 'dns' })).toThrow(
      /VITE_TENANCY_RESOLUTION/,
    );
    expect(() => parseEnv({ ...ok, VITE_DEFAULT_LOCALE: 'fr' })).toThrow(/VITE_DEFAULT_LOCALE/);
    expect(() => parseEnv({ ...ok, VITE_SUPPORTED_LOCALES: 'en,fr' })).toThrow(
      /VITE_SUPPORTED_LOCALES/,
    );
  });
});
