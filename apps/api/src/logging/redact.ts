/**
 * Secret masking for log lines (spec §14.6): pino `redact` handles the known paths, and the
 * `maskSecrets` formatter masks any remaining property whose name looks like a secret.
 */

/** Property names that are masked wherever they appear in a log line. */
export const SECRET_KEY = /(secret|password|token|key|dsn|url_enc)/i;

/** Names matched by `SECRET_KEY` that are identifiers rather than secrets. */
const ALLOWED_KEYS = new Set(['keyid', 'kid', 'keys', 'apikeyid', 'monkey', 'hotkey']);

/**
 * Token counts (AI usage, §11.7 and §17.5) match `SECRET_KEY` by name. They are kept only while
 * the value is a number, so a real token stored under one of these names is still masked.
 */
const COUNT_KEYS = new Set(['tokens', 'inputtokens', 'outputtokens', 'thresholdtokens']);

/** Paths masked by pino's `redact` option before serialization. */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
];

export const CENSOR = '[redacted]';

const MAX_DEPTH = 6;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

export function isSecretKey(name: string): boolean {
  return SECRET_KEY.test(name) && !ALLOWED_KEYS.has(name.toLowerCase());
}

/**
 * Returns a copy of `obj` with secret-looking properties replaced by `[redacted]`, recursing
 * into plain objects and arrays. Class instances (errors, streams, dates) are left untouched.
 */
export function maskSecrets<T>(obj: T, depth = MAX_DEPTH): T {
  if (depth < 0) return obj;
  if (Array.isArray(obj)) {
    return obj.map((item: unknown) => maskSecrets(item, depth - 1)) as T;
  }
  if (!isPlainObject(obj)) return obj;
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (isSecretKey(key) && !(typeof value === 'number' && COUNT_KEYS.has(key.toLowerCase()))) {
      out[key] = value === undefined || value === null || value === '' ? value : CENSOR;
      changed = changed || out[key] !== value;
      continue;
    }
    const masked = maskSecrets(value, depth - 1);
    changed = changed || masked !== value;
    out[key] = masked;
  }
  return (changed ? out : obj) as T;
}
