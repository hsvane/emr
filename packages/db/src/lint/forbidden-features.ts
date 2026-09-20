/**
 * Scanner behind the forbidden-features test (spec §7.1, CLAUDE.md rule 5): shared code may not
 * use Postgres-only features, so that Stage 10 adds a dialect instead of rewriting queries.
 * Dialect implementations under `packages/db/src/dialects/**` are the only place they belong.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

export interface ForbiddenToken {
  name: string;
  pattern: RegExp;
  hint: string;
}

export const FORBIDDEN_TOKENS: readonly ForbiddenToken[] = [
  {
    name: 'jsonb operator',
    pattern: /(->>?|#>>?|@>|<@|\?\||\?&)\s*'[^']*'|::jsonb\b|\bjsonb_[a-z_]+\(/,
    hint: 'use jsonGet() from @mjolnir/db/sql',
  },
  {
    name: 'RETURNING on update/delete',
    pattern: /\b(update|delete)\b[\s\S]{0,400}?\breturning\b/i,
    hint: 'select the row again inside the transaction',
  },
  {
    name: 'ILIKE',
    // The operator followed by an operand; the `ilike` helper identifier is followed by `(`, `,` or `}`.
    pattern: /\bilike\s+(?![=:,)}\]])/i,
    hint: 'use ilike() from @mjolnir/db/sql',
  },
  {
    name: 'LISTEN/NOTIFY',
    // The statements inside a string or template; `server.listen(` is not SQL.
    pattern: /['"`]\s*(listen|unlisten|notify)\b|\bpg_notify\s*\(/i,
    hint: 'use the events table (spec §12.7)',
  },
  {
    name: 'advisory lock',
    pattern: /\bpg_(try_)?advisory_(xact_)?lock\b/i,
    hint: 'use the locks table / dialect lock module',
  },
  {
    name: 'array type or operator',
    pattern: /\b(any|all)\s*\(\s*array\[|\barray\[|::[a-z]+\[\]|\.array\(\)/i,
    hint: 'use a join table or a json column',
  },
];

export interface ForbiddenHit {
  file: string;
  line: number;
  token: string;
  hint: string;
}

const SOURCE = /\.(ts|tsx|js|mjs|cjs|sql)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'coverage', '.turbo', 'generated']);

/** Lists source files under `dir`, skipping build outputs. */
export function listFiles(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const name of entries) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(name)) files.push(...listFiles(full));
    } else if (SOURCE.test(name)) {
      files.push(full);
    }
  }
  return files;
}

/**
 * Strips comment lines so that a hint such as "no `ILIKE` here" in a doc comment does not count.
 * Comments are the only place the tokens may legitimately be mentioned in shared code.
 */
function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`])\/\/[^\n]*/g, (_m, lead: string) => lead)
    .replace(/^\s*--[^\n]*/gm, '');
}

export function scanText(text: string): { token: string; hint: string; line: number }[] {
  const stripped = stripComments(text);
  const hits: { token: string; hint: string; line: number }[] = [];
  for (const token of FORBIDDEN_TOKENS) {
    const match = token.pattern.exec(stripped);
    if (!match) continue;
    const line = stripped.slice(0, match.index).split('\n').length;
    hits.push({ token: token.name, hint: token.hint, line });
  }
  return hits;
}

export interface ScanOptions {
  /** Absolute roots to scan. */
  roots: string[];
  /** Paths (relative to `base`, forward slashes) whose prefix exempts a file. */
  allow: string[];
  base: string;
}

export function scanForbiddenFeatures(options: ScanOptions): ForbiddenHit[] {
  const hits: ForbiddenHit[] = [];
  for (const root of options.roots) {
    for (const file of listFiles(root)) {
      const rel = relative(options.base, file).replaceAll('\\', '/');
      if (options.allow.some((prefix) => rel.startsWith(prefix))) continue;
      for (const hit of scanText(readFileSync(file, 'utf8'))) {
        hits.push({ file: rel, ...hit });
      }
    }
  }
  return hits;
}
