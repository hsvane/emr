/**
 * Storage driver contract (spec §11.5). Keys are opaque, slash-separated paths; the API prefixes
 * every key with `t/<tenantId>/` before it reaches a driver, so drivers never see tenant ids and
 * every operation of a request stays inside its tenant's prefix.
 */
import type { Readable } from 'node:stream';

export interface PutOptions {
  contentType: string;
  /** Size in bytes when known; the S3 driver needs it for single-part uploads of streams. */
  size?: number;
  /**
   * Replace an existing object. Off by default: content-addressed uploads never need it and a
   * silent overwrite would let one row's bytes change under another. Rejected with
   * `ObjectExistsError` when false and the key is taken.
   */
  overwrite?: boolean;
}

export interface StoredObject {
  stream: Readable;
  contentType: string | undefined;
  size: number | undefined;
}

export interface SignedUrlOptions {
  /** Seconds until the URL stops working. */
  expiresIn: number;
  /** Suggested download name and disposition (`attachment` for content that could execute). */
  disposition?: 'inline' | 'attachment';
  filename?: string;
  contentType?: string;
}

export interface StorageDriver {
  readonly kind: 'local' | 's3';
  put(key: string, body: Readable | Buffer, options: PutOptions): Promise<void>;
  get(key: string): Promise<StoredObject>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  /**
   * A URL that serves the object without further authentication. The S3 driver pre-signs a GET;
   * the local driver returns `null` and the API serves the object itself through a signed route.
   */
  signedUrl(key: string, options: SignedUrlOptions): Promise<string | null>;
}

export class StorageKeyError extends Error {
  constructor(key: string) {
    super(`invalid storage key: ${key}`);
    this.name = 'StorageKeyError';
  }
}

export class ObjectExistsError extends Error {
  constructor(public readonly key: string) {
    super(`object already exists: ${key}`);
    this.name = 'ObjectExistsError';
  }
}

export class ObjectNotFoundError extends Error {
  constructor(public readonly key: string) {
    super(`object not found: ${key}`);
    this.name = 'ObjectNotFoundError';
  }
}

const SEGMENT = /^[A-Za-z0-9._-]+$/;

/**
 * Keys are validated before any driver call: relative, no empty or dotted segments, only a safe
 * character set. This is the first line of the traversal defence; the local driver adds a realpath
 * check after resolution.
 */
export function assertKey(key: string): void {
  if (key.length === 0 || key.length > 512) throw new StorageKeyError(key);
  const segments = key.split('/');
  for (const segment of segments) {
    if (!SEGMENT.test(segment) || segment === '.' || segment === '..') {
      throw new StorageKeyError(key);
    }
  }
}
