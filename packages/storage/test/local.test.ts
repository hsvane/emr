import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  assertKey,
  createLocalDriver,
  ObjectExistsError,
  ObjectNotFoundError,
  StorageKeyError,
} from '../src/index.js';

async function read(stream: Readable): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString('utf8');
}

describe('local driver', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'mjolnir-storage-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('writes, reads, checks and deletes objects under the root', async () => {
    const driver = createLocalDriver({ root: path.join(dir, 'root') });
    const key = 't/tenant-1/2026/09/file-1/report.txt';
    await driver.put(key, Readable.from(Buffer.from('hello')), { contentType: 'text/plain' });
    expect(await driver.exists(key)).toBe(true);
    const object = await driver.get(key);
    expect(object.size).toBe(5);
    expect(await read(object.stream)).toBe('hello');
    expect(await driver.signedUrl(key, { expiresIn: 60 })).toBeNull();
    await driver.delete(key);
    expect(await driver.exists(key)).toBe(false);
    await expect(driver.get(key)).rejects.toBeInstanceOf(ObjectNotFoundError);
    await driver.delete(key); // idempotent
  });

  it('never replaces an object unless asked to', async () => {
    const driver = createLocalDriver({ root: path.join(dir, 'root') });
    const key = 't/tenant-1/audit/2026-09.jsonl';
    await driver.put(key, Buffer.from('one'), { contentType: 'text/plain' });
    await expect(
      driver.put(key, Buffer.from('two'), { contentType: 'text/plain' }),
    ).rejects.toBeInstanceOf(ObjectExistsError);
    expect(await read((await driver.get(key)).stream)).toBe('one');
    await driver.put(key, Buffer.from('two'), { contentType: 'text/plain', overwrite: true });
    expect(await read((await driver.get(key)).stream)).toBe('two');
  });

  it('refuses keys that could escape the root', async () => {
    const driver = createLocalDriver({ root: path.join(dir, 'root') });
    const bad = ['../x', 't/../../etc/passwd', '/abs', 't//x', 't/./x', 't/a b', '', 't/x\\y'];
    for (const key of bad) {
      await expect(driver.exists(key)).rejects.toBeInstanceOf(StorageKeyError);
      expect(() => assertKey(key)).toThrow(StorageKeyError);
    }
  });

  it('refuses paths that resolve outside the root through a symlink', async () => {
    const root = path.join(dir, 'linked-root');
    const driver = createLocalDriver({ root });
    await driver.put('t/x/keep.txt', Buffer.from('x'), { contentType: 'text/plain' });
    const outside = path.join(dir, 'outside');
    await mkdir(outside, { recursive: true });
    try {
      await symlink(outside, path.join(root, 't', 'escape'), 'dir');
    } catch {
      return; // symlinks need privileges on some Windows hosts; the realpath check runs on CI
    }
    await expect(driver.exists('t/escape/file.txt')).rejects.toBeInstanceOf(StorageKeyError);
  });
});
