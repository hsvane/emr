/**
 * Session cookie attributes across topologies (spec §9.1, §14.2 Security review item 3): the
 * `__Host-` prefix and `Secure` flag must track `APP_API_URL`'s protocol, and every cookie stays
 * `HttpOnly`/`SameSite=Lax` regardless of it.
 */
import { describe, expect, it } from 'vitest';

import {
  clearedCookieOptions,
  cookiePolicy,
  sessionCookieName,
  sessionCookieOptions,
} from '../src/lib/cookies.js';

describe('cookies (spec §9.1)', () => {
  it('is insecure and unprefixed over plain HTTP (dev)', () => {
    const policy = cookiePolicy({ APP_API_URL: 'http://localhost:4000' } as never);
    expect(policy.secure).toBe(false);
    expect(sessionCookieName(policy, 'admin')).toBe('sid_admin');
    const options = sessionCookieOptions(policy, new Date());
    expect(options).toMatchObject({ httpOnly: true, secure: false, sameSite: 'lax', path: '/' });
  });

  it('is secure and __Host--prefixed over HTTPS (production)', () => {
    const policy = cookiePolicy({ APP_API_URL: 'https://api.example.com' } as never);
    expect(policy.secure).toBe(true);
    expect(sessionCookieName(policy, 'admin')).toBe('__Host-sid_admin');
    const options = sessionCookieOptions(policy, new Date());
    expect(options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
  });

  it('falls back to insecure for a malformed APP_API_URL', () => {
    const policy = cookiePolicy({ APP_API_URL: 'not a url' } as never);
    expect(policy.secure).toBe(false);
  });

  it('clears the cookie with the same attributes it was set with', () => {
    const secure = cookiePolicy({ APP_API_URL: 'https://api.example.com' } as never);
    expect(clearedCookieOptions(secure)).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
    });
    const insecure = cookiePolicy({ APP_API_URL: 'http://localhost:4000' } as never);
    expect(clearedCookieOptions(insecure)).toMatchObject({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
    });
  });
});
