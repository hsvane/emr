import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  aad,
  CryptoError,
  decrypt,
  encrypt,
  envKeyProvider,
  hmac,
  isCurrent,
  parseCiphertext,
  randomToken,
  sha256,
  timingSafeEqual,
} from '../src/index.js';

const K1 = randomBytes(32).toString('base64');
const K2 = randomBytes(32).toString('base64');

describe('encryption at rest (§14.4)', () => {
  const provider = envKeyProvider(new Map([['k1', K1]]), 'k1');
  const rowAad = aad('tenants', 'db_url_enc', '018f0000-0000-7000-8000-000000000001');

  it('round-trips with the v1 envelope format', () => {
    const ciphertext = encrypt(provider, 'postgres://user:pw@host/db', rowAad);
    expect(ciphertext).toMatch(/^v1\.k1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(decrypt(provider, ciphertext, rowAad)).toBe('postgres://user:pw@host/db');
    expect(isCurrent(provider, ciphertext)).toBe(true);
  });

  it('rejects tampered ciphertext', () => {
    const ciphertext = encrypt(provider, 'secret', rowAad);
    const parts = ciphertext.split('.');
    const data = Buffer.from(parts[4] as string, 'base64url');
    data[0] = (data[0] as number) ^ 0xff;
    parts[4] = data.toString('base64url');
    expect(() => decrypt(provider, parts.join('.'), rowAad)).toThrowError(
      expect.objectContaining({ code: 'tampered' }),
    );
  });

  it('rejects the wrong AAD (another row or column)', () => {
    const ciphertext = encrypt(provider, 'secret', rowAad);
    const otherRow = aad('tenants', 'db_url_enc', '018f0000-0000-7000-8000-000000000002');
    const otherColumn = aad(
      'tenants',
      'db_readonly_url_enc',
      '018f0000-0000-7000-8000-000000000001',
    );
    expect(() => decrypt(provider, ciphertext, otherRow)).toThrow(CryptoError);
    expect(() => decrypt(provider, ciphertext, otherColumn)).toThrow(CryptoError);
  });

  it('decrypts with a retired key and encrypts with the active one', () => {
    const old = envKeyProvider(new Map([['k1', K1]]), 'k1');
    const ciphertext = encrypt(old, 'secret', rowAad);
    const rotated = envKeyProvider(
      new Map([
        ['k1', K1],
        ['k2', K2],
      ]),
      'k2',
    );
    expect(decrypt(rotated, ciphertext, rowAad)).toBe('secret');
    expect(isCurrent(rotated, ciphertext)).toBe(false);
    expect(parseCiphertext(encrypt(rotated, 'secret', rowAad)).kid).toBe('k2');
    expect(rotated.kids()).toEqual(['k2', 'k1']);
  });

  it('reports unknown key ids and malformed envelopes', () => {
    const ciphertext = encrypt(provider, 'secret', rowAad);
    const other = envKeyProvider(new Map([['k9', K2]]), 'k9');
    expect(() => decrypt(other, ciphertext, rowAad)).toThrowError(
      expect.objectContaining({ code: 'unknown_kid' }),
    );
    expect(() => decrypt(provider, 'v2.k1.a.b.c', rowAad)).toThrowError(
      expect.objectContaining({ code: 'bad_format' }),
    );
    expect(() => decrypt(provider, 'plain text', rowAad)).toThrowError(
      expect.objectContaining({ code: 'bad_format' }),
    );
  });

  it('refuses a provider whose active kid is missing or whose key is not 32 bytes', () => {
    expect(() => envKeyProvider(new Map([['k1', K1]]), 'k2')).toThrow(CryptoError);
    expect(() => envKeyProvider(new Map([['k1', 'c2hvcnQ=']]), 'k1')).toThrow(CryptoError);
  });
});

describe('hashing helpers', () => {
  it('hashes and signs deterministically', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hmac('key', 'abc')).toHaveLength(64);
    expect(hmac('key', 'abc')).toBe(hmac('key', 'abc'));
    expect(hmac('key', 'abc')).not.toBe(hmac('other', 'abc'));
  });

  it('compares in constant time and generates url-safe tokens', () => {
    expect(timingSafeEqual('abc', 'abc')).toBe(true);
    expect(timingSafeEqual('abc', 'abd')).toBe(false);
    expect(timingSafeEqual('abc', 'abcd')).toBe(false);
    expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken(16)).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });
});
