import { describe, expect, it } from 'vitest';

import { hashPassword, needsRehash, verifyPassword } from '../src/index.js';

describe('password hashing', () => {
  it('produces an Argon2id hash that verifies and rejects other passwords', async () => {
    const hashed = await hashPassword('correct horse battery staple');
    expect(hashed.startsWith('$argon2id$')).toBe(true);
    expect(hashed).toContain('m=65536,t=3,p=1');
    await expect(verifyPassword(hashed, 'correct horse battery staple')).resolves.toBe(true);
    await expect(verifyPassword(hashed, 'wrong')).resolves.toBe(false);
    expect(needsRehash(hashed)).toBe(false);
  });

  it('never throws on malformed hashes and flags them for rehash', async () => {
    await expect(verifyPassword('not-a-hash', 'x')).resolves.toBe(false);
    expect(needsRehash('not-a-hash')).toBe(true);
    expect(needsRehash('$argon2id$v=19$m=4096,t=3,p=1$AAAA$BBBB')).toBe(true);
  });
});
