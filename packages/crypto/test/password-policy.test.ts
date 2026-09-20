import { describe, expect, it } from 'vitest';

import {
  BloomFilter,
  checkPasswordPolicy,
  dummyPasswordHash,
  isBreachedPassword,
  verifyPassword,
} from '../src/index.js';

describe('bloom filter', () => {
  it('round-trips through serialization and never misses an added item', () => {
    const filter = BloomFilter.sized(100, 0.01);
    const items = Array.from({ length: 100 }, (_, i) => `item-${i}`);
    for (const item of items) filter.add(item);
    const copy = BloomFilter.deserialize(filter.serialize());
    for (const item of items) expect(copy.has(item)).toBe(true);
    const misses = Array.from({ length: 1000 }, (_, i) => `other-${i}`).filter((item) =>
      copy.has(item),
    );
    expect(misses.length).toBeLessThan(30);
  });
});

describe('password policy', () => {
  it('rejects short, breached and email-equal passwords', () => {
    expect(checkPasswordPolicy('short')).toBe('too_short');
    expect(checkPasswordPolicy('password1234')).toBe('breached');
    expect(checkPasswordPolicy('Qwertyuiop123')).toBe('breached');
    expect(checkPasswordPolicy('Owner@Example.com', { email: 'owner@example.com' })).toBe(
      'equals_email',
    );
    expect(checkPasswordPolicy('correct horse battery staple')).toBeNull();
    expect(isBreachedPassword('letmein123')).toBe(true);
  });

  it('provides a stable dummy hash that verifies nothing', async () => {
    const first = await dummyPasswordHash();
    expect(await dummyPasswordHash()).toBe(first);
    expect(await verifyPassword(first, 'anything')).toBe(false);
  });
});
