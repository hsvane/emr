/**
 * Local filesystem driver (spec §11.5). Objects live under `root/<key>`; the resolved path must
 * stay inside the real root (symlinks resolved) or the call is refused. Reads and writes stream.
 */
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, realpath, rm, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import {
  assertKey,
  ObjectExistsError,
  ObjectNotFoundError,
  StorageKeyError,
  type PutOptions,
  type StorageDriver,
  type StoredObject,
} from './types.js';

export interface LocalDriverOptions {
  root: string;
}

export function createLocalDriver(options: LocalDriverOptions): StorageDriver {
  const root = path.resolve(options.root);
  let realRoot: string | undefined;

  async function rootPath(): Promise<string> {
    if (!realRoot) {
      await mkdir(root, { recursive: true });
      realRoot = await realpath(root);
    }
    return realRoot;
  }

  /** Resolves a key to an absolute path inside the root; refuses anything that escapes it. */
  async function resolve(key: string): Promise<string> {
    assertKey(key);
    const base = await rootPath();
    const target = path.resolve(base, ...key.split('/'));
    if (target !== base && !target.startsWith(base + path.sep)) throw new StorageKeyError(key);
    // The parent may not exist yet (first write); check the closest existing ancestor.
    let probe = path.dirname(target);
    for (;;) {
      try {
        const real = await realpath(probe);
        if (real !== base && !real.startsWith(base + path.sep)) throw new StorageKeyError(key);
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        const parent = path.dirname(probe);
        if (parent === probe) throw new StorageKeyError(key);
        probe = parent;
      }
    }
    return target;
  }

  return {
    kind: 'local',
    async put(key, body, options: PutOptions) {
      const target = await resolve(key);
      await mkdir(path.dirname(target), { recursive: true });
      const source = Buffer.isBuffer(body) ? Readable.from(body) : body;
      try {
        await pipeline(
          source,
          createWriteStream(target, { flags: options.overwrite ? 'w' : 'wx' }),
        );
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new ObjectExistsError(key);
        throw error;
      }
    },
    async get(key): Promise<StoredObject> {
      const target = await resolve(key);
      let size: number;
      try {
        const info = await stat(target);
        if (!info.isFile()) throw new ObjectNotFoundError(key);
        size = info.size;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new ObjectNotFoundError(key);
        throw error;
      }
      return { stream: createReadStream(target), contentType: undefined, size };
    },
    async delete(key) {
      const target = await resolve(key);
      try {
        await unlink(target);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      // Drop the now-empty object directory (`<fileId>/`) but never anything above it.
      await rm(path.dirname(target), { recursive: false, force: true }).catch(() => undefined);
    },
    async exists(key) {
      const target = await resolve(key);
      try {
        return (await stat(target)).isFile();
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
        throw error;
      }
    },
    async signedUrl() {
      return null;
    },
  };
}
