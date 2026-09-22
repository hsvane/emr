/**
 * Validation of a parsed `mjolnir.config` (spec §5.4): coercion of the raw strings into the
 * types of `ConfigSchema`, defaults, semantic checks per key and explicit cross-field rules.
 *
 * Messages are written for the operator running `pnpm config:validate`; the values of secret
 * keys are never echoed.
 */
import type { TSchema } from '@sinclair/typebox';

import { splitList } from './parse.js';
import {
  CONFIG_KEYS,
  ConfigSchema,
  keyMeta,
  keysFor,
  type ConfigKey,
  type Consumer,
  type MjolnirConfig,
  type Semantic,
} from './schema.js';

export interface ConfigProblem {
  key: string;
  message: string;
}

export interface ValidateOptions {
  /**
   * Require the `generated` secrets (`SECURITY_ENCRYPTION_KEYS`, `SECURITY_STATE_SECRET`,
   * `META_WEBHOOK_VERIFY_TOKEN`) to be present. `config:validate` leaves it off so the example
   * file validates in CI; `config:generate` and the API boot turn it on.
   */
  requireGeneratedSecrets?: boolean;
  /**
   * Validate only the keys of one consumer (a generated `.env` holds nothing else). Keys outside
   * the set take their defaults silently, even when required, and never produce problems.
   */
  consumer?: Consumer;
}

export interface ValidationResult {
  /** The typed configuration, or `null` when there is at least one problem. */
  config: MjolnirConfig | null;
  problems: ConfigProblem[];
  warnings: ConfigProblem[];
}

export class ConfigError extends Error {
  override readonly name = 'ConfigError';

  constructor(readonly problems: ConfigProblem[]) {
    super(formatProblems(problems));
  }
}

export function formatProblems(problems: ConfigProblem[]): string {
  const lines = problems.map((problem) => `  - ${problem.key}: ${problem.message}`);
  return `invalid configuration (${problems.length} problem${problems.length === 1 ? '' : 's'}):\n${lines.join('\n')}`;
}

/** Validates raw string values and returns the typed configuration plus every problem found. */
export function validateConfig(
  raw: Record<string, string>,
  options: ValidateOptions = {},
): ValidationResult {
  const problems: ConfigProblem[] = [];
  const warnings: ConfigProblem[] = [];
  const known = new Set<string>(CONFIG_KEYS);
  const inScope = options.consumer ? new Set<ConfigKey>(keysFor(options.consumer)) : null;
  const scoped = (key: ConfigKey) => inScope === null || inScope.has(key);

  for (const key of Object.keys(raw)) {
    if (!known.has(key)) warnings.push({ key, message: 'unknown key, ignored' });
  }

  const values: Record<string, unknown> = {};
  for (const key of CONFIG_KEYS) {
    const schema = ConfigSchema.properties[key] as TSchema;
    const coerced = scoped(key)
      ? coerce(key, schema, raw[key])
      : { value: schema['default'] as unknown };
    if (coerced.problem) {
      problems.push({ key, message: coerced.problem });
      values[key] = schema['default'];
    } else {
      values[key] = coerced.value;
    }
  }

  const config = values as MjolnirConfig;
  const failedKeys = new Set(problems.map((problem) => problem.key));
  const report = (key: ConfigKey, message: string) => {
    // One message per key: a structural problem already explains the failure.
    if (failedKeys.has(key) || !scoped(key)) return;
    failedKeys.add(key);
    problems.push({ key, message });
  };
  const warn = (key: ConfigKey, message: string) => warnings.push({ key, message });

  for (const key of CONFIG_KEYS) {
    const meta = keyMeta(key);
    const value = config[key];
    if (typeof value !== 'string' || !scoped(key)) continue;
    if (value === '') {
      if (!meta.required) continue;
      if (meta.generated) {
        if (options.requireGeneratedSecrets) {
          report(key, 'is required; run ./script/reconfigure.sh to generate it');
        }
      } else {
        report(key, 'is required');
      }
      continue;
    }
    if (meta.semantic) {
      const detail = checkSemantic(meta.semantic, value);
      if (detail) report(key, meta.secret ? detail : `${detail} (got ${quote(value)})`);
    }
  }

  checkCrossField(config, report, warn);

  return { config: problems.length === 0 ? config : null, problems, warnings };
}

type Coerced = { value: unknown; problem?: undefined } | { value?: undefined; problem: string };

const INTEGER = /^-?\d+$/;

function coerce(key: ConfigKey, schema: TSchema, rawValue: string | undefined): Coerced {
  const def = schema['default'] as unknown;
  const secret = keyMeta(key).secret === true;
  const got = (value: string) => (secret ? '' : ` (got ${quote(value)})`);

  // An absent or empty value means "use the default"; required keys have no such fallback.
  if (rawValue === undefined || rawValue === '') {
    return { value: keyMeta(key).required ? '' : def };
  }

  switch (schema['type']) {
    case 'string':
      return { value: rawValue };
    case 'boolean': {
      if (rawValue === 'true') return { value: true };
      if (rawValue === 'false') return { value: false };
      return { problem: `must be true or false${got(rawValue)}` };
    }
    case 'integer': {
      if (!INTEGER.test(rawValue)) return { problem: `must be an integer${got(rawValue)}` };
      const value = Number(rawValue);
      const minimum = schema['minimum'] as number | undefined;
      const maximum = schema['maximum'] as number | undefined;
      if (!Number.isSafeInteger(value)) return { problem: `must be an integer${got(rawValue)}` };
      if (minimum !== undefined && value < minimum) {
        return { problem: `must be at least ${minimum}${got(rawValue)}` };
      }
      if (maximum !== undefined && value > maximum) {
        return { problem: `must be at most ${maximum}${got(rawValue)}` };
      }
      return { value };
    }
    default: {
      const allowed = schema['enumValues'] as readonly string[] | undefined;
      if (!allowed) return { value: rawValue };
      if (allowed.includes(rawValue)) return { value: rawValue };
      return { problem: `must be one of: ${allowed.join(', ')}${got(rawValue)}` };
    }
  }
}

function quote(value: string): string {
  const shown = value.length > 60 ? `${value.slice(0, 57)}...` : value;
  return JSON.stringify(shown);
}

// ---------------------------------------------------------------------------------------------
// Semantic checks
// ---------------------------------------------------------------------------------------------

const HOSTNAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i;
const IPV6 = /^\[?[0-9a-f:.]*:[0-9a-f:.]*\]?$/i;
const LABEL = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
const LOCALE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PATH_PREFIX = /^\/[A-Za-z0-9_\-/]*$/;
const GRAPH_VERSION = /^v\d+\.\d+$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const IPV4_CIDR = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(\/\d{1,2})?$/;
const IPV6_CIDR = /^[0-9a-f:.]*:[0-9a-f:.]*(\/\d{1,3})?$/i;

/** Returns a problem message or `undefined` when `value` satisfies the semantic. */
export function checkSemantic(semantic: Semantic, value: string): string | undefined {
  switch (semantic) {
    case 'url':
      return isUrl(value) ? undefined : 'must be a valid URL';
    case 'dsn':
      return isUrl(value, true)
        ? undefined
        : 'must be a connection URL such as postgres://user:pass@host:5432/db';
    case 'email':
      return /^[^\s@]+@[^\s@]+$/.test(value) ? undefined : 'must be an email address';
    case 'hostname':
      return isHostname(value) ? undefined : 'must be a hostname or IP address';
    case 'hostname-list': {
      const bad = splitList(value).find((item) => !isHostname(item));
      return bad === undefined ? undefined : `contains an invalid host ${quote(bad)}`;
    }
    case 'label':
      return LABEL.test(value) ? undefined : 'must be a DNS label (letters, digits and hyphens)';
    case 'locale':
      return LOCALE.test(value) ? undefined : 'must be a BCP 47 locale such as en or pt-BR';
    case 'locale-list': {
      const items = splitList(value);
      if (items.length === 0) return 'must list at least one locale';
      const bad = items.find((item) => !LOCALE.test(item));
      return bad === undefined ? undefined : `contains an invalid locale ${quote(bad)}`;
    }
    case 'origin-list': {
      const bad = splitList(value).find((item) => !isHttpOrigin(item));
      return bad === undefined ? undefined : `contains an invalid origin ${quote(bad)}`;
    }
    case 'path':
      if (!PATH_PREFIX.test(value)) return 'must be an absolute path such as /site';
      if (value.length > 1 && value.endsWith('/')) return 'must not end with a slash';
      return undefined;
    case 'timezone':
      return isTimeZone(value)
        ? undefined
        : 'must be an IANA time zone such as UTC or Europe/Madrid';
    case 'identifier':
      return IDENTIFIER.test(value)
        ? undefined
        : 'must contain only letters, digits and underscores';
    case 'base64-32':
      return isBase64Of(value, 32)
        ? undefined
        : 'must be base64 of 32 bytes (openssl rand -base64 32)';
    case 'encryption-keys':
      return checkEncryptionKeys(value);
    case 'trust-proxy':
      return isTrustProxy(value)
        ? undefined
        : 'must be true, false or a comma-separated list of IPs/CIDRs';
    case 'graph-version':
      return GRAPH_VERSION.test(value) ? undefined : 'must look like v23.0';
    default:
      return undefined;
  }
}

function isUrl(value: string, requireDatabase = false): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (!value.includes('://') || url.hostname === '') return false;
  if (requireDatabase && url.pathname.replace(/^\/+/, '') === '') return false;
  return true;
}

function isHttpOrigin(value: string): boolean {
  if (!isUrl(value)) return false;
  const url = new URL(value);
  return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value;
}

function isHostname(value: string): boolean {
  return (value.length <= 253 && HOSTNAME.test(value)) || IPV6.test(value);
}

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function isBase64Of(value: string, bytes: number): boolean {
  if (value.length % 4 !== 0 || !BASE64.test(value)) return false;
  try {
    return atob(value).length === bytes;
  } catch {
    return false;
  }
}

/** Parses `kid:base64,...` and returns the key ids; `undefined` when the list is malformed. */
export function parseEncryptionKeys(value: string): Map<string, string> | undefined {
  const keys = new Map<string, string>();
  for (const item of splitList(value)) {
    const separator = item.indexOf(':');
    if (separator <= 0) return undefined;
    const kid = item.slice(0, separator);
    const material = item.slice(separator + 1);
    if (!IDENTIFIER.test(kid) || !isBase64Of(material, 32) || keys.has(kid)) return undefined;
    keys.set(kid, material);
  }
  return keys.size === 0 ? undefined : keys;
}

function checkEncryptionKeys(value: string): string | undefined {
  return parseEncryptionKeys(value)
    ? undefined
    : 'must be a comma-separated list of kid:base64(32 bytes) with unique key ids';
}

function isTrustProxy(value: string): boolean {
  if (value === 'true' || value === 'false') return true;
  const items = splitList(value);
  if (items.length === 0) return false;
  return items.every((item) => {
    const v4 = IPV4_CIDR.exec(item);
    if (v4) {
      const octets = v4.slice(1, 5).map(Number);
      const prefix = v4[5] === undefined ? 32 : Number(v4[5].slice(1));
      return octets.every((octet) => octet <= 255) && prefix <= 32;
    }
    if (IPV6_CIDR.test(item)) {
      const prefix = item.split('/')[1];
      return prefix === undefined || Number(prefix) <= 128;
    }
    return false;
  });
}

// ---------------------------------------------------------------------------------------------
// Cross-field rules (spec §5.4)
// ---------------------------------------------------------------------------------------------

type Report = (key: ConfigKey, message: string) => void;

function checkCrossField(config: MjolnirConfig, report: Report, warn: Report): void {
  const requireWhen = (condition: string, keys: ConfigKey[]) => {
    for (const key of keys) {
      if (config[key] === '') report(key, `is required when ${condition}`);
    }
  };

  // APP
  for (const key of ['APP_URL', 'APP_API_URL'] as const) {
    if (config[key] !== '' && !isHttpUrl(config[key])) report(key, 'must be an http(s) URL');
  }
  const locales = splitList(config.APP_SUPPORTED_LOCALES);
  if (
    config.APP_DEFAULT_LOCALE !== '' &&
    locales.length > 0 &&
    !locales.includes(config.APP_DEFAULT_LOCALE)
  ) {
    report(
      'APP_DEFAULT_LOCALE',
      `must be listed in APP_SUPPORTED_LOCALES (${config.APP_SUPPORTED_LOCALES})`,
    );
  }

  // TENANCY
  if (config.TENANCY_MODE === 'multi' && config.DB_ADMIN_URL === '') {
    warn('DB_ADMIN_URL', 'is empty; managed tenant provisioning will be unavailable (spec 6.5)');
  }

  // DB
  for (const key of ['DB_URL', 'DB_ADMIN_URL', 'DB_READONLY_URL'] as const) {
    const value = config[key];
    if (value === '') continue;
    const scheme = value.slice(0, value.indexOf('://')).toLowerCase();
    const schemes = DSN_SCHEMES[config.DB_DRIVER] ?? [];
    if (!schemes.includes(scheme)) {
      report(
        key,
        `must use a ${schemes.join(' or ')} scheme to match DB_DRIVER=${config.DB_DRIVER}`,
      );
    }
  }
  if (config.DB_POOL_MIN > config.DB_POOL_MAX) report('DB_POOL_MIN', 'must not exceed DB_POOL_MAX');

  // REDIS
  if (config.REDIS_URL !== '' && !/^rediss?:\/\//.test(config.REDIS_URL)) {
    report('REDIS_URL', 'must use the redis:// or rediss:// scheme');
  }
  if (config.REDIS_REQUIRED) requireWhen('REDIS_REQUIRED=true', ['REDIS_URL']);

  // STORAGE
  if (config.STORAGE_DRIVER === 's3') {
    requireWhen('STORAGE_DRIVER=s3', [
      'STORAGE_S3_BUCKET',
      'STORAGE_S3_ACCESS_KEY',
      'STORAGE_S3_SECRET_KEY',
    ]);
  }

  // SMTP
  if (config.SMTP_PASSWORD !== '' && config.SMTP_USER === '') {
    report('SMTP_USER', 'is required when SMTP_PASSWORD is set');
  }

  // META
  if (config.META_ENABLED) {
    requireWhen('META_ENABLED=true', [
      'META_APP_ID',
      'META_APP_SECRET',
      'META_LOGIN_CONFIG_ID',
      'META_WEBHOOK_VERIFY_TOKEN',
    ]);
  }

  // TRANSLATION
  switch (config.TRANSLATION_DEFAULT_PROVIDER) {
    case 'deepl':
      requireWhen('TRANSLATION_DEFAULT_PROVIDER=deepl', ['TRANSLATION_DEEPL_API_KEY']);
      break;
    case 'llm':
      requireWhen('TRANSLATION_DEFAULT_PROVIDER=llm', [
        'TRANSLATION_LLM_BASE_URL',
        'TRANSLATION_LLM_API_KEY',
        'TRANSLATION_LLM_MODEL',
      ]);
      break;
    default:
      break;
  }

  // AI
  if (config.AI_ENABLED && config.AI_DRIVER === 'none') {
    report('AI_DRIVER', 'must be openai-compatible or anthropic when AI_ENABLED=true');
  }
  if (config.AI_DRIVER === 'openai-compatible')
    requireWhen('AI_DRIVER=openai-compatible', ['AI_BASE_URL']);
  if (config.AI_DRIVER === 'anthropic') requireWhen('AI_DRIVER=anthropic', ['AI_API_KEY']);
  if (config.AI_DRIVER !== 'none') requireWhen(`AI_DRIVER=${config.AI_DRIVER}`, ['AI_CHAT_MODEL']);

  // SECURITY
  const keys =
    config.SECURITY_ENCRYPTION_KEYS === ''
      ? undefined
      : parseEncryptionKeys(config.SECURITY_ENCRYPTION_KEYS);
  if (keys && !keys.has(config.SECURITY_ENCRYPTION_ACTIVE_KID)) {
    report(
      'SECURITY_ENCRYPTION_ACTIVE_KID',
      `must be one of the key ids in SECURITY_ENCRYPTION_KEYS (${[...keys.keys()].join(', ')})`,
    );
  }

  // SERVICES
  if (config.SERVICES_API_PORT === config.SERVICES_PANEL_PORT) {
    report('SERVICES_PANEL_PORT', 'must differ from SERVICES_API_PORT');
  }
}

const DSN_SCHEMES: Record<MjolnirConfig['DB_DRIVER'], string[]> = {
  postgres: ['postgres', 'postgresql'],
  mariadb: ['mariadb', 'mysql'],
};

function isHttpUrl(value: string): boolean {
  return isUrl(value) && /^https?:\/\//i.test(value);
}
