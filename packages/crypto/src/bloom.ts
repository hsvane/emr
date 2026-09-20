/**
 * Minimal Bloom filter (spec §14.3) used for the offline breached-password check. Membership
 * uses Kirsch–Mitzenmacher double hashing over one SHA-256 digest, so a filter serialized by
 * `scripts/build-bloom.ts` is reproduced exactly at runtime. False positives only reject a
 * password that happens to collide; false negatives cannot happen for listed passwords.
 */
import { createHash } from 'node:crypto';

export interface SerializedBloom {
  /** Number of bits. */
  m: number;
  /** Number of hash functions. */
  k: number;
  /** Bit set, base64. */
  bits: string;
}

export class BloomFilter {
  private readonly bits: Uint8Array;

  constructor(
    readonly m: number,
    readonly k: number,
    bits?: Uint8Array,
  ) {
    if (!Number.isInteger(m) || m <= 0 || !Number.isInteger(k) || k <= 0) {
      throw new RangeError('bloom filter needs positive integer m and k');
    }
    this.bits = bits ?? new Uint8Array(Math.ceil(m / 8));
    if (this.bits.length !== Math.ceil(m / 8)) {
      throw new RangeError('bloom filter bit set does not match m');
    }
  }

  /** Sizes a filter for `n` items at false-positive rate `p`. */
  static sized(n: number, p: number): BloomFilter {
    const m = Math.ceil((-n * Math.log(p)) / Math.LN2 ** 2);
    const k = Math.max(1, Math.round((m / n) * Math.LN2));
    return new BloomFilter(m, k);
  }

  static deserialize(input: SerializedBloom): BloomFilter {
    return new BloomFilter(input.m, input.k, new Uint8Array(Buffer.from(input.bits, 'base64')));
  }

  serialize(): SerializedBloom {
    return { m: this.m, k: this.k, bits: Buffer.from(this.bits).toString('base64') };
  }

  private positions(item: string): number[] {
    const digest = createHash('sha256').update(item, 'utf8').digest();
    // Two independent 32-bit values from the digest; `+ 1` keeps h2 odd so the sequence covers m.
    const h1 = digest.readUInt32BE(0);
    const h2 = (digest.readUInt32BE(4) | 1) >>> 0;
    const out: number[] = [];
    for (let i = 0; i < this.k; i += 1) {
      out.push(Number((BigInt(h1) + BigInt(i) * BigInt(h2)) % BigInt(this.m)));
    }
    return out;
  }

  add(item: string): void {
    for (const position of this.positions(item)) {
      const byte = position >>> 3;
      this.bits[byte] = (this.bits[byte] as number) | (1 << (position & 7));
    }
  }

  has(item: string): boolean {
    return this.positions(item).every(
      (position) => ((this.bits[position >>> 3] as number) & (1 << (position & 7))) !== 0,
    );
  }
}
