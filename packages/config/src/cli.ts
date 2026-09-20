/**
 * `pnpm config:validate [file] [--strict]` and `pnpm config:generate [file]` (spec §5.4).
 * Exit codes: 0 ok, 1 configuration problems, 2 usage or I/O error.
 */
import { relative, resolve } from 'node:path';

import { generateAll } from './generate.js';
import { REPO_ROOT, defaultConfigPath, readConfigFile, writeGeneratedFiles } from './load.js';
import { ConfigParseError } from './parse.js';
import { formatProblems, validateConfig, type ConfigProblem } from './validate.js';

const USAGE = `usage:
  config validate [file] [--strict]   check the file (default: mjolnir.config, else the example)
  config generate [file]              validate strictly and write every generated file (spec 5.5)`;

function main(argv: string[]): number {
  const [command, ...rest] = argv;
  const strict = rest.includes('--strict');
  const positional = rest.filter((arg) => !arg.startsWith('--'));
  const unknownFlags = rest.filter((arg) => arg.startsWith('--') && arg !== '--strict');
  if (unknownFlags.length > 0 || positional.length > 1) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }

  switch (command) {
    case 'validate':
      return validate(positional[0] ? fromRoot(positional[0]) : defaultConfigPath(), strict);
    case 'generate':
      return generate(positional[0] ? fromRoot(positional[0]) : defaultConfigPath());
    default:
      process.stderr.write(`${USAGE}\n`);
      return 2;
  }
}

function validate(path: string, strict: boolean): number {
  const file = read(path);
  if (!file) return 2;
  const result = validateConfig(file.raw, { requireGeneratedSecrets: strict });
  printWarnings(result.warnings);
  if (!result.config) {
    process.stderr.write(`${display(path)}: ${formatProblems(result.problems)}\n`);
    return 1;
  }
  process.stdout.write(
    `${display(path)}: ok (${Object.keys(file.raw).length} keys, sha256 ${file.hash.slice(0, 12)})\n`,
  );
  return 0;
}

function generate(path: string): number {
  const file = read(path);
  if (!file) return 2;
  const result = validateConfig(file.raw, { requireGeneratedSecrets: true });
  printWarnings(result.warnings);
  if (!result.config) {
    process.stderr.write(`${display(path)}: ${formatProblems(result.problems)}\n`);
    return 1;
  }
  try {
    const files = generateAll(result.config, { hash: file.hash, rootDir: REPO_ROOT });
    for (const written of writeGeneratedFiles(files, REPO_ROOT)) {
      process.stdout.write(`wrote ${written}\n`);
    }
  } catch (error) {
    process.stderr.write(
      `generate failed: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 1;
  }
  return 0;
}

function read(path: string) {
  try {
    return readConfigFile(path);
  } catch (error) {
    if (error instanceof ConfigParseError) {
      process.stderr.write(`${display(path)}: ${error.message}\n`);
    } else {
      process.stderr.write(
        `cannot read ${display(path)}: ${error instanceof Error ? error.message : String(error)}\n`,
      );
    }
    return undefined;
  }
}

function printWarnings(warnings: ConfigProblem[]): void {
  for (const warning of warnings)
    process.stderr.write(`warning: ${warning.key}: ${warning.message}\n`);
}

/** The root scripts delegate through pnpm --filter, so a relative [file] is relative to the repo root. */
function fromRoot(path: string): string {
  return resolve(REPO_ROOT, path);
}

function display(path: string): string {
  const rel = relative(REPO_ROOT, path);
  return rel.startsWith('..') ? path : rel.replace(/\\/g, '/');
}

process.exit(main(process.argv.slice(2)));
