/**
 * `pnpm i18n:check [--strict]`. Exit 1 on missing, extra or empty keys and on keys the code
 * asks for that `en` lacks; unused keys are a warning unless `--strict` is given.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkCatalogs, listSourceFiles, readCatalogs } from './check.js';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');
const strict = process.argv.includes('--strict');

const sources = ['apps/api/src', 'apps/adminpanel/src', 'packages']
  .flatMap((dir) => listSourceFiles(resolve(repoRoot, dir)))
  .filter((file) => !file.startsWith(resolve(repoRoot, 'packages/i18n')))
  .map((file) => readFileSync(file, 'utf8'));

// `emails` is read by template name (packages/email-templates), `validation` by Ajv keyword
// (apps/api error handler): neither appears as a literal key in the code.
const report = checkCatalogs(readCatalogs(resolve(here, '../messages')), {
  sources,
  dynamicNamespaces: ['emails', 'validation'],
});

for (const [locale, namespaces] of Object.entries(report.missing)) {
  for (const [namespace, keys] of Object.entries(namespaces)) {
    console.error(`missing in ${locale}/${namespace}.json: ${keys.join(', ')}`);
  }
}
for (const [locale, namespaces] of Object.entries(report.extra)) {
  for (const [namespace, keys] of Object.entries(namespaces)) {
    console.error(`not in en, extra in ${locale}/${namespace}.json: ${keys.join(', ')}`);
  }
}
for (const [locale, keys] of Object.entries(report.empty)) {
  console.error(`empty values in ${locale}: ${keys.join(', ')}`);
}
if (report.undefined.length) {
  console.error(`used in code but not in en: ${report.undefined.join(', ')}`);
}
if (report.unused.length) {
  console.warn(`unused keys (${report.unused.length}): ${report.unused.join(', ')}`);
}

if (!report.ok || (strict && report.unused.length)) {
  console.error('i18n:check failed');
  process.exit(1);
}
console.log('i18n:check ok');
