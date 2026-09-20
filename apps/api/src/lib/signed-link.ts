/**
 * Signed one-time link tokens (spec §9.3): invitation and password-reset links carry a random
 * secret plus the tenant id, signed with `SECURITY_STATE_SECRET`. The database stores only the
 * SHA-256 of the secret; the signature lets the API reject a token forged for another tenant
 * before touching any table.
 */
import { hmac, randomToken, timingSafeEqual } from '@mjolnir/crypto';

export interface LinkToken {
  tenantId: string;
  /** Random secret; its SHA-256 is what the table stores. */
  secret: string;
}

export interface LinkCodec {
  /** Mints a fresh secret and returns the token that goes in the link. */
  issue(tenantId: string): { token: string; secret: string };
  /** Null when the token is not ours or is not for `tenantId`. */
  parse(token: string, tenantId: string): LinkToken | null;
}

const SIGNATURE_LENGTH = 32;

export function linkCodec(secret: string, scope: string): LinkCodec {
  const sign = (body: string) => hmac(secret, `${scope}:${body}`).slice(0, SIGNATURE_LENGTH);
  return {
    issue(tenantId) {
      const linkSecret = randomToken(32);
      const body = Buffer.from(JSON.stringify({ t: tenantId, s: linkSecret }), 'utf8').toString(
        'base64url',
      );
      return { token: `${body}.${sign(body)}`, secret: linkSecret };
    },
    parse(token, tenantId) {
      const dot = token.lastIndexOf('.');
      if (dot <= 0) return null;
      const body = token.slice(0, dot);
      if (!timingSafeEqual(token.slice(dot + 1), sign(body))) return null;
      let parsed: unknown;
      try {
        parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      } catch {
        return null;
      }
      if (typeof parsed !== 'object' || parsed === null) return null;
      const { t, s } = parsed as { t?: unknown; s?: unknown };
      if (typeof t !== 'string' || typeof s !== 'string') return null;
      if (!timingSafeEqual(t, tenantId)) return null;
      return { tenantId: t, secret: s };
    },
  };
}
