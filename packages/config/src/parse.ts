/**
 * Dependency-free parser of the `mjolnir.config` format (spec §5.2).
 *
 * `KEY=VALUE` lines, one per line; `#` starts a comment; blank lines allowed; values may be
 * wrapped in single or double quotes; no variable interpolation; no multi-line values. The
 * format is a strict subset of what bash sources with `set -a; . ./mjolnir.config; set +a`.
 *
 * This module has no imports on purpose: it is used by the config CLI, by the API at boot (to
 * read the generated `.env`) and by tests, and must never pull a third-party dependency.
 */

const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

export class ConfigParseError extends Error {
  override readonly name = 'ConfigParseError';

  constructor(
    readonly line: number,
    readonly detail: string,
  ) {
    super(`line ${line}: ${detail}`);
  }
}

/** Parses `text` and returns the raw string values. Later occurrences of a key win. */
export function parseMjolnirConfig(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = source.split(/\r?\n/);

  for (let index = 0; index < lines.length; index += 1) {
    const lineNumber = index + 1;
    const line = (lines[index] ?? '').trim();
    if (line === '' || line.startsWith('#')) continue;

    const separator = line.indexOf('=');
    if (separator === -1) {
      throw new ConfigParseError(lineNumber, `expected KEY=VALUE, got "${line}"`);
    }

    let key = line.slice(0, separator).trim();
    if (key.startsWith('export ')) key = key.slice('export '.length).trim();
    if (!KEY_PATTERN.test(key)) {
      throw new ConfigParseError(lineNumber, `invalid key "${key}"`);
    }

    values[key] = parseValue(line.slice(separator + 1), lineNumber);
  }

  return values;
}

function parseValue(rawValue: string, lineNumber: number): string {
  const trimmed = rawValue.trim();
  if (trimmed === '') return '';

  const quote = trimmed[0];
  if (quote === '"' || quote === "'") {
    const closing = trimmed.indexOf(quote, 1);
    if (closing === -1) {
      throw new ConfigParseError(lineNumber, `unterminated ${quote} quote`);
    }
    const rest = trimmed.slice(closing + 1).trim();
    if (rest !== '' && !rest.startsWith('#')) {
      throw new ConfigParseError(lineNumber, `unexpected text after closing quote: "${rest}"`);
    }
    return trimmed.slice(1, closing);
  }

  // Unquoted: a `#` preceded by whitespace starts a trailing comment (bash semantics).
  const comment = trimmed.search(/\s#/);
  const value = comment === -1 ? trimmed : trimmed.slice(0, comment);
  return value.trim();
}

/**
 * Serializes a value for a `KEY=VALUE` file readable by `parseMjolnirConfig`, dotenv and bash.
 * Values that are safe as-is are written bare; everything else is double-quoted.
 */
export function formatConfigValue(value: string): string {
  if (value === '') return '';
  if (/^[A-Za-z0-9_./:@+,=%-]+$/.test(value)) return value;
  // Single quotes are literal for bash, dotenv and this parser: the safest choice.
  if (!value.includes("'")) return `'${value}'`;
  // Double quotes are only safe when nothing inside would be interpreted by bash or dotenv.
  if (!value.includes('"') && !/[$`\\]/.test(value)) return `"${value}"`;
  throw new Error('value cannot be represented as a single-line quoted string');
}

/** Splits a comma-separated list value, trimming items and dropping empty ones. */
export function splitList(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}
