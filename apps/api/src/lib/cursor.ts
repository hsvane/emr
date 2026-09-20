/**
 * Signed pagination cursors (spec §10.4): the sort key and id of the last item, base64url encoded
 * and signed with `SECURITY_STATE_SECRET` so a client cannot forge one that skips into
 * arbitrary positions or carries a different sort key than the route uses.
 */
import { hmac, timingSafeEqual } from '@mjolnir/crypto';

import { AppError } from './problem.js';

/** A cursor must be a JSON object; routes give it the static type of their sort key. */
export type CursorPayload = Record<string, string | number | null>;

export interface CursorCodec {
  encode(payload: CursorPayload): string;
  /** Throws a 400 `validation_failed` problem on the `cursor` field when the value is not ours. */
  decode<T extends CursorPayload>(cursor: string, check: (value: unknown) => value is T): T;
}

const SIGNATURE_LENGTH = 32;

export function cursorCodec(secret: string, scope: string): CursorCodec {
  const sign = (body: string) => hmac(secret, `${scope}:${body}`).slice(0, SIGNATURE_LENGTH);
  const invalid = () =>
    new AppError({
      status: 400,
      code: 'validation_failed',
      errors: [{ path: '/cursor', code: 'invalid', message: 'invalid cursor' }],
    });
  return {
    encode(payload) {
      const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
      return `${body}.${sign(body)}`;
    },
    decode(cursor, check) {
      const dot = cursor.lastIndexOf('.');
      if (dot <= 0) throw invalid();
      const body = cursor.slice(0, dot);
      if (!timingSafeEqual(cursor.slice(dot + 1), sign(body))) throw invalid();
      let parsed: unknown;
      try {
        parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      } catch {
        throw invalid();
      }
      if (!check(parsed)) throw invalid();
      return parsed;
    },
  };
}
