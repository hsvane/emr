/**
 * Encryption at rest and hashing helpers (spec §14.4).
 *
 * Ciphertext format: `v1.<kid>.<iv>.<tag>.<data>`, every part base64url. The additional
 * authenticated data binds a value to its table, column and row id, so a ciphertext copied to
 * another row or column fails to decrypt. Keys come from `SECURITY_ENCRYPTION_KEYS` through a
 * `KeyProvider`; retired keys stay in the list until every value has been re-encrypted with the
 * active one (Stage 3 adds the `keys:rotate` job).
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual as nodeTimingSafeEqual,
} from 'node:crypto';

export const CIPHERTEXT_VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

export type CryptoErrorCode = 'unknown_kid' | 'tampered' | 'bad_format' | 'bad_key';

export class CryptoError extends Error {
  constructor(
    readonly code: CryptoErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CryptoError';
  }
}

export interface KeyProvider {
  /** Key id used for new ciphertexts. */
  readonly activeKid: string;
  /** Raw 32-byte key for `kid`, or `undefined` for an unknown id. */
  key(kid: string): Buffer | undefined;
  /** Every known key id, active first. */
  kids(): string[];
}

/**
 * Key provider backed by the parsed `SECURITY_ENCRYPTION_KEYS` map (`kid -> base64`) and
 * `SECURITY_ENCRYPTION_ACTIVE_KID`.
 */
export function envKeyProvider(keys: ReadonlyMap<string, string>, activeKid: string): KeyProvider {
  const decoded = new Map<string, Buffer>();
  for (const [kid, material] of keys) {
    const raw = Buffer.from(material, 'base64');
    if (raw.length !== KEY_BYTES) {
      throw new CryptoError('bad_key', `encryption key "${kid}" must be 32 bytes`);
    }
    decoded.set(kid, raw);
  }
  if (!decoded.has(activeKid)) {
    throw new CryptoError('unknown_kid', `active key id "${activeKid}" is not in the key list`);
  }
  return {
    activeKid,
    key: (kid) => decoded.get(kid),
    kids: () => [activeKid, ...[...decoded.keys()].filter((kid) => kid !== activeKid)],
  };
}

/** Builds the additional authenticated data of a stored secret: `"<table>|<column>|<rowId>"`. */
export function aad(table: string, column: string, rowId: string): string {
  return `${table}|${column}|${rowId}`;
}

function b64url(buffer: Buffer): string {
  return buffer.toString('base64url');
}

/** Encrypts `plaintext` with the active key. `aadValue` is the string from `aad()`. */
export function encrypt(
  provider: KeyProvider,
  plaintext: string | Buffer,
  aadValue: string,
): string {
  const key = provider.key(provider.activeKid);
  if (!key) throw new CryptoError('unknown_kid', `unknown key id "${provider.activeKid}"`);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(aadValue, 'utf8'));
  const data = Buffer.concat([
    cipher.update(typeof plaintext === 'string' ? Buffer.from(plaintext, 'utf8') : plaintext),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [CIPHERTEXT_VERSION, provider.activeKid, b64url(iv), b64url(tag), b64url(data)].join('.');
}

export interface ParsedCiphertext {
  version: string;
  kid: string;
  iv: Buffer;
  tag: Buffer;
  data: Buffer;
}

/** Splits a ciphertext into its parts without decrypting; throws `bad_format` when malformed. */
export function parseCiphertext(ciphertext: string): ParsedCiphertext {
  const parts = ciphertext.split('.');
  if (parts.length !== 5 || parts[0] !== CIPHERTEXT_VERSION) {
    throw new CryptoError('bad_format', 'ciphertext is not a v1 envelope');
  }
  const [version, kid, ivPart, tagPart, dataPart] = parts as [
    string,
    string,
    string,
    string,
    string,
  ];
  const iv = Buffer.from(ivPart, 'base64url');
  const tag = Buffer.from(tagPart, 'base64url');
  const data = Buffer.from(dataPart, 'base64url');
  if (kid === '' || iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
    throw new CryptoError('bad_format', 'ciphertext has malformed parts');
  }
  return { version, kid, iv, tag, data };
}

/** Decrypts a ciphertext produced by `encrypt`, with any key the provider still knows. */
export function decryptBuffer(provider: KeyProvider, ciphertext: string, aadValue: string): Buffer {
  const parsed = parseCiphertext(ciphertext);
  const key = provider.key(parsed.kid);
  if (!key) throw new CryptoError('unknown_kid', `unknown key id "${parsed.kid}"`);
  const decipher = createDecipheriv(ALGORITHM, key, parsed.iv, { authTagLength: TAG_BYTES });
  decipher.setAAD(Buffer.from(aadValue, 'utf8'));
  decipher.setAuthTag(parsed.tag);
  try {
    return Buffer.concat([decipher.update(parsed.data), decipher.final()]);
  } catch {
    throw new CryptoError('tampered', 'ciphertext failed authentication');
  }
}

export function decrypt(provider: KeyProvider, ciphertext: string, aadValue: string): string {
  return decryptBuffer(provider, ciphertext, aadValue).toString('utf8');
}

/** Whether a ciphertext was produced with the active key (false means it is due for rotation). */
export function isCurrent(provider: KeyProvider, ciphertext: string): boolean {
  return parseCiphertext(ciphertext).kid === provider.activeKid;
}

/** Hex SHA-256 of a string or buffer (session tokens, API keys, password reset tokens). */
export function sha256(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex');
}

/** Hex HMAC-SHA-256 with `secret` (signed cursors and state parameters). */
export function hmac(secret: string | Buffer, input: string | Buffer): string {
  return createHmac('sha256', secret).update(input).digest('hex');
}

/** Constant-time comparison of two strings of possibly different length. */
export function timingSafeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) {
    // Compare against itself to keep the timing independent of the mismatch position.
    nodeTimingSafeEqual(left, left);
    return false;
  }
  return nodeTimingSafeEqual(left, right);
}

/** `bytes` random bytes as base64url (default 32, i.e. 256 bits). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export { PASSWORD_HASH_PARAMS, hashPassword, needsRehash, verifyPassword } from './password.js';
export { BloomFilter } from './bloom.js';
export type { SerializedBloom } from './bloom.js';
export {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  checkPasswordPolicy,
  dummyPasswordHash,
  isBreachedPassword,
} from './password-policy.js';
export type { PasswordPolicyViolation } from './password-policy.js';
