/**
 * Session cookie naming and attributes (spec §9.1). One cookie per tenant slug lets a platform
 * session and a tenant session coexist in the same browser; the `__Host-` prefix pins the
 * cookie to the origin when the API is served over HTTPS.
 */
import type { CookieSerializeOptions } from '@fastify/cookie';

import type { MjolnirConfig } from '@mjolnir/config';

export interface CookiePolicy {
  /** `true` when `APP_API_URL` is HTTPS: `__Host-` prefix and `Secure`. */
  secure: boolean;
}

export function cookiePolicy(config: MjolnirConfig): CookiePolicy {
  let secure = false;
  try {
    secure = new URL(config.APP_API_URL).protocol === 'https:';
  } catch {
    secure = false;
  }
  return { secure };
}

export function sessionCookieName(policy: CookiePolicy, slug: string): string {
  return policy.secure ? `__Host-sid_${slug}` : `sid_${slug}`;
}

export function sessionCookieOptions(
  policy: CookiePolicy,
  absoluteExpiresAt: Date,
): CookieSerializeOptions {
  return {
    httpOnly: true,
    secure: policy.secure,
    sameSite: 'lax',
    path: '/',
    expires: absoluteExpiresAt,
  };
}

export function clearedCookieOptions(policy: CookiePolicy): CookieSerializeOptions {
  return { httpOnly: true, secure: policy.secure, sameSite: 'lax', path: '/' };
}
