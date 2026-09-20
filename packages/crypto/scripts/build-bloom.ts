/**
 * Rebuilds `src/breached-passwords.json` from `data/breached-passwords.txt` (one password per
 * line, `#` comments allowed). Run `pnpm --filter @mjolnir/crypto build:bloom` after editing
 * the list; the JSON is committed so the runtime never reads the plain list.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BloomFilter } from '../src/bloom.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'data', 'breached-passwords.txt');
const target = join(root, 'src', 'breached-passwords.json');

const passwords = new Set(
  readFileSync(source, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
    .map((line) => line.toLowerCase()),
);
const filter = BloomFilter.sized(Math.max(passwords.size, 1), 0.001);
for (const password of passwords) filter.add(password);
writeFileSync(target, `${JSON.stringify({ count: passwords.size, ...filter.serialize() })}\n`);
process.stdout.write(`bloom filter: ${passwords.size} passwords, m=${filter.m}, k=${filter.k}\n`);
