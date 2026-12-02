/**
 * `ConfigSchema`: every key of `mjolnir.config` (spec §5.3) with its type, default, description
 * and metadata (`consumers`, `secret`, `generated`, `semantic`). The order of the properties is
 * the order of the key reference and of `mjolnir.config.example`; a unit test keeps the three in
 * sync.
 */
import { Type, type Static, type TLiteral, type TSchema, type TUnion } from '@sinclair/typebox';

/** Who reads a key (spec §5.3 legend). `api` covers the API and the worker. */
export const CONSUMERS = ['api', 'panel', 'infra', 'db', 'scripts'] as const;
export type Consumer = (typeof CONSUMERS)[number];

/** Extra validation applied to string keys after the structural check. */
export type Semantic =
  | 'url'
  | 'dsn'
  | 'email'
  | 'hostname'
  | 'hostname-list'
  | 'label'
  | 'locale'
  | 'locale-list'
  | 'origin-list'
  | 'path'
  | 'timezone'
  | 'identifier'
  | 'base64-32'
  | 'encryption-keys'
  | 'trust-proxy'
  | 'graph-version';

export interface KeyMeta {
  /** Who consumes the key; drives the generators (spec §5.5). */
  consumers: readonly Consumer[];
  /** Secret at rest: never mapped into the panel `.env`, never logged. */
  secret?: boolean;
  /** Empty in the example; `reconfigure.sh` generates a value. Required once generated. */
  generated?: boolean;
  /**
   * Must be set explicitly (spec §5.3 "Required: yes"): an empty value is an error instead of
   * falling back to the default. Every other key takes its default when empty or absent.
   */
  required?: boolean;
  semantic?: Semantic;
}

type Opts = KeyMeta & { description: string };

const str = (def: string, opts: Opts) => Type.String({ default: def, ...opts });
const bool = (def: boolean, opts: Opts) => Type.Boolean({ default: def, ...opts });
const int = (def: number, opts: Opts & { minimum?: number; maximum?: number }) =>
  Type.Integer({ default: def, minimum: 0, ...opts });
/** Tuple of literal schemas, so `Static` yields the union of the values rather than `string`. */
type LiteralsOf<T extends readonly string[]> = {
  -readonly [K in keyof T]: T[K] extends string ? TLiteral<T[K]> : never;
};
const oneOf = <const T extends readonly string[]>(
  values: T,
  def: T[number],
  opts: Opts,
): TUnion<LiteralsOf<T>> =>
  Type.Union(
    values.map((value) => Type.Literal(value)),
    { default: def, ...opts, enumValues: values },
  ) as unknown as TUnion<LiteralsOf<T>>;

const api = ['api'] as const;
const apiPanel = ['api', 'panel'] as const;
const apiDb = ['api', 'db'] as const;

export const ConfigSchema = Type.Object(
  {
    // APP_* — identity and public URLs
    APP_ENV: oneOf(['development', 'test', 'production'], 'development', {
      description: 'Runtime environment.',
      consumers: CONSUMERS,
    }),
    APP_URL: str('http://localhost:5173', {
      description: 'Public URL of the panel origin (links in emails, CORS).',
      consumers: apiPanel,
      required: true,
      semantic: 'url',
    }),
    APP_API_URL: str('http://localhost:5173/api', {
      description: 'Public URL of the API as seen by browsers (OAuth redirect URIs, signed URLs).',
      consumers: apiPanel,
      required: true,
      semantic: 'url',
    }),
    APP_BASE_DOMAIN: str('localhost', {
      description: 'Base hostname; required when tenants are resolved by subdomain.',
      consumers: apiPanel,
      semantic: 'hostname',
    }),
    APP_DEFAULT_LOCALE: str('en', {
      description: 'Locale used when nothing else decides one.',
      consumers: ['api', 'panel', 'db'],
      semantic: 'locale',
    }),
    APP_SUPPORTED_LOCALES: str('en,es', {
      description: 'Locales offered to users (comma-separated).',
      consumers: apiPanel,
      semantic: 'locale-list',
    }),
    APP_OWNER_EMAIL: str('owner@example.com', {
      description: 'Email of the first owner user created by `pnpm seed` when no user exists yet.',
      consumers: ['db'],
      semantic: 'email',
    }),

    // TENANCY_* — tenancy mode and resolution
    TENANCY_MODE: oneOf(['single', 'multi'], 'single', {
      description: 'single (one organization) | multi (database per tenant).',
      consumers: ['api', 'panel', 'db'],
    }),
    TENANCY_RESOLUTION: oneOf(['subdomain', 'path', 'both'], 'path', {
      description: 'How the tenant is resolved in multi mode.',
      consumers: apiPanel,
    }),
    TENANCY_PATH_PREFIX: str('/site', {
      description: 'Path prefix for path resolution (`/site/<slug>/...`).',
      consumers: apiPanel,
      semantic: 'path',
    }),
    TENANCY_ADMIN_SUBDOMAIN: str('admin', {
      description: 'Subdomain label of the platform admin panel.',
      consumers: apiPanel,
      semantic: 'label',
    }),
    TENANCY_API_SUBDOMAIN: str('api', {
      description: 'Subdomain label of the API in the subdomain topology.',
      consumers: api,
      semantic: 'label',
    }),
    TENANCY_MAX_TENANT_POOLS: int(50, {
      description: 'Maximum number of tenant connection pools kept open at once.',
      consumers: apiDb,
      minimum: 1,
    }),
    TENANCY_DB_NAME_PREFIX: str('mj_t_', {
      description: 'Prefix of the database names created for tenants.',
      consumers: api,
      semantic: 'identifier',
    }),

    // DB_* — primary database
    DB_DRIVER: oneOf(['postgres', 'mariadb'], 'postgres', {
      description: 'Database dialect.',
      consumers: ['api', 'db', 'infra'],
    }),
    DB_URL: str('postgres://mjolnir:mjolnir@127.0.0.1:5432/mjolnir', {
      description: 'DSN of the system database.',
      consumers: ['api', 'db'],
      secret: true,
      required: true,
      semantic: 'dsn',
    }),
    DB_ADMIN_URL: str('', {
      description: 'DSN of a role allowed to CREATE DATABASE / CREATE USER (managed provisioning).',
      consumers: api,
      secret: true,
      semantic: 'dsn',
    }),
    DB_POOL_MIN: int(0, {
      description: 'Minimum connections of the system pool.',
      consumers: apiDb,
    }),
    DB_POOL_MAX: int(10, {
      description: 'Maximum connections of the system pool.',
      consumers: apiDb,
      minimum: 1,
    }),
    DB_TENANT_POOL_MAX: int(5, {
      description: 'Maximum connections of each tenant pool.',
      consumers: apiDb,
      minimum: 1,
    }),
    DB_SSL: bool(false, {
      description: 'Use TLS for database connections.',
      consumers: ['api', 'db'],
    }),
    DB_LOG_QUERIES: bool(false, {
      description: 'Log every SQL statement (development only).',
      consumers: apiDb,
    }),

    // DB_READONLY_* — read replica
    DB_READONLY_URL: str('', {
      description: 'DSN of a read replica; empty routes every read to the primary.',
      consumers: ['api', 'db'],
      secret: true,
      semantic: 'dsn',
    }),
    DB_READONLY_POOL_MAX: int(10, {
      description: 'Maximum connections of the read-only pool.',
      consumers: apiDb,
      minimum: 1,
    }),

    // REDIS_* — optional fast paths
    REDIS_URL: str('', {
      description: 'redis:// URL; empty selects the SQL implementations of every store.',
      consumers: api,
      secret: true,
      semantic: 'url',
    }),
    REDIS_REQUIRED: bool(false, {
      description: 'Refuse to start when Redis is configured but unreachable.',
      consumers: api,
    }),
    REDIS_KEY_PREFIX: str('mj', {
      description: 'Prefix of every Redis key.',
      consumers: api,
    }),

    // AI_* — SSRF guard of AI provider calls (§11.7, §14.5); the providers are platform settings
    AI_ALLOW_HOSTS: str('', {
      description:
        'Hosts AI calls may reach on private or loopback addresses (self-hosted models).',
      consumers: api,
      semantic: 'hostname-list',
    }),

    // LOG_* — logging
    LOG_LEVEL: oneOf(['trace', 'debug', 'info', 'warn', 'error', 'fatal'], 'info', {
      description: 'Minimum level written.',
      consumers: api,
    }),
    LOG_DIR: str('./logs', {
      description: 'Directory of the log files.',
      consumers: ['api', 'scripts'],
    }),
    LOG_PRETTY: bool(true, {
      description: 'Pretty-print logs on stdout (development).',
      consumers: api,
    }),
    LOG_ROTATE_MAX_SIZE_MB: int(50, {
      description: 'Rotate a log file when it exceeds this size, in megabytes.',
      consumers: api,
      minimum: 1,
    }),
    LOG_ROTATE_MAX_FILES: int(10, {
      description: 'Number of rotated files kept per stream.',
      consumers: api,
      minimum: 1,
    }),
    LOG_PERF_ENABLED: bool(true, {
      description: 'Enable the performance log stream and page timing reports (§17.5).',
      consumers: apiPanel,
    }),
    LOG_METRICS_TOKEN: str('', {
      description: 'Bearer token required by GET /metrics; empty disables the endpoint.',
      consumers: api,
      secret: true,
    }),
    LOG_OTEL_EXPORTER_URL: str('', {
      description: 'OTLP/HTTP endpoint for traces; empty disables tracing.',
      consumers: api,
      semantic: 'url',
    }),

    // SECURITY_* — secrets and policies
    SECURITY_ENCRYPTION_KEYS: str('', {
      description:
        'Encryption keys as a list of kid:base64(32 bytes); generated by reconfigure.sh.',
      consumers: apiDb,
      secret: true,
      required: true,
      generated: true,
      semantic: 'encryption-keys',
    }),
    SECURITY_ENCRYPTION_ACTIVE_KID: str('k1', {
      description: 'Key id used to encrypt new values.',
      consumers: apiDb,
      required: true,
      semantic: 'identifier',
    }),
    SECURITY_STATE_SECRET: str('', {
      description: 'base64(32 bytes) used to sign state tokens; generated by reconfigure.sh.',
      consumers: api,
      secret: true,
      required: true,
      generated: true,
      semantic: 'base64-32',
    }),
    SECURITY_TRUST_PROXY: str('false', {
      description: 'Trust X-Forwarded-* headers: true/false or a comma-separated list of CIDRs.',
      consumers: api,
      semantic: 'trust-proxy',
    }),
    SECURITY_CORS_EXTRA_ORIGINS: str('', {
      description: 'Extra origins allowed by CORS (comma-separated).',
      consumers: api,
      semantic: 'origin-list',
    }),
    SECURITY_API_KEY_PREFIX: str('mj', {
      description: 'Prefix of generated API keys.',
      consumers: api,
      semantic: 'identifier',
    }),

    // SERVICES_* — development services managed by service.sh
    SERVICES_DATA_DIR: str('./data', {
      description: 'Directory holding the data of every managed service.',
      consumers: ['infra', 'scripts'],
    }),
    SERVICES_API_HOST: str('127.0.0.1', {
      description: 'Bind address of the API.',
      consumers: ['api', 'scripts'],
      semantic: 'hostname',
    }),
    SERVICES_API_PORT: int(3000, {
      description: 'Port of the API.',
      consumers: ['api', 'panel', 'scripts'],
      minimum: 1,
      maximum: 65535,
    }),
    SERVICES_PANEL_PORT: int(5173, {
      description: 'Port of the panel dev server.',
      consumers: ['panel', 'scripts'],
      minimum: 1,
      maximum: 65535,
    }),
    SERVICES_WORKER_ENABLED: bool(true, {
      description: 'Start the worker process with service.sh.',
      consumers: ['scripts'],
    }),
    SERVICES_DB_MANAGED: bool(true, {
      description: 'Run the database with docker compose.',
      consumers: ['infra', 'scripts'],
    }),
    SERVICES_DB_PORT: int(5432, {
      description: 'Host port of the managed database (5432 for postgres, 3306 for mariadb).',
      consumers: ['infra'],
      minimum: 1,
      maximum: 65535,
    }),
    SERVICES_MAILPIT_ENABLED: bool(true, {
      description: 'Run Mailpit (SMTP sink with a web UI).',
      consumers: ['infra'],
    }),
    SERVICES_MAILPIT_SMTP_PORT: int(1025, {
      description: 'Host SMTP port of Mailpit.',
      consumers: ['infra'],
      minimum: 1,
      maximum: 65535,
    }),
    SERVICES_MAILPIT_UI_PORT: int(8025, {
      description: 'Host UI port of Mailpit.',
      consumers: ['infra'],
      minimum: 1,
      maximum: 65535,
    }),
    SERVICES_MINIO_ENABLED: bool(false, {
      description: 'Run MinIO (S3-compatible storage).',
      consumers: ['infra'],
    }),
    SERVICES_MINIO_PORT: int(9000, {
      description: 'Host API port of MinIO.',
      consumers: ['infra'],
      minimum: 1,
      maximum: 65535,
    }),
    SERVICES_MINIO_CONSOLE_PORT: int(9001, {
      description: 'Host console port of MinIO.',
      consumers: ['infra'],
      minimum: 1,
      maximum: 65535,
    }),
    SERVICES_REDIS_ENABLED: bool(false, { description: 'Run Redis.', consumers: ['infra'] }),
    SERVICES_REDIS_PORT: int(6379, {
      description: 'Host port of Redis.',
      consumers: ['infra'],
      minimum: 1,
      maximum: 65535,
    }),
    SERVICES_LIBRETRANSLATE_ENABLED: bool(false, {
      description: 'Run LibreTranslate.',
      consumers: ['infra'],
    }),
    SERVICES_LIBRETRANSLATE_PORT: int(5000, {
      description: 'Host port of LibreTranslate.',
      consumers: ['infra'],
      minimum: 1,
      maximum: 65535,
    }),
    SERVICES_OBSERVABILITY_ENABLED: bool(false, {
      description: 'Run the observability stack (Loki + Alloy + Grafana).',
      consumers: ['infra'],
    }),
    SERVICES_GRAFANA_PORT: int(3001, {
      description: 'Host port of Grafana.',
      consumers: ['infra'],
      minimum: 1,
      maximum: 65535,
    }),
    SERVICES_PROMETHEUS_PORT: int(9090, {
      description: 'Host port of Prometheus.',
      consumers: ['infra'],
      minimum: 1,
      maximum: 65535,
    }),
  },
  { additionalProperties: false },
);

/**
 * Keys that moved from `mjolnir.config` to platform settings (spec §5.3, §11.4). They are not
 * read from any file any more: `validateConfig` warns when one is still present (reconfigure
 * imports it into the settings once) and fills them with these defaults; the API then serves
 * them live from the settings (`apps/api/src/lib/platform-config.ts`). Their types keep
 * `config.<KEY>` working for every consumer.
 */
export const RuntimeKeysSchema = Type.Object({
  APP_NAME: str('Cleft Care EMR', {
    description: 'Product name shown in the panel, emails and API metadata.',
    consumers: api,
  }),
  TENANCY_RESERVED_SLUGS: str('admin,api,app,www,mail,platform,system,static,files,health', {
    description: 'Slugs that can never be used by a tenant.',
    consumers: api,
  }),
  TENANCY_IMPERSONATION_ENABLED: bool(true, {
    description: 'Allow platform administrators to impersonate tenant users.',
    consumers: api,
  }),
  TENANCY_IMPERSONATION_MAX_MINUTES: int(60, {
    description: 'Maximum lifetime of an impersonation session, in minutes.',
    consumers: api,
    minimum: 1,
  }),
  STORAGE_DRIVER: oneOf(['local', 's3'], 'local', {
    description: 'Storage driver.',
    consumers: api,
  }),
  STORAGE_LOCAL_ROOT: str('./data/storage', {
    description: 'Root directory of the local driver.',
    consumers: ['api', 'scripts'],
  }),
  STORAGE_S3_ENDPOINT: str('', {
    description: 'S3 endpoint URL; empty means AWS.',
    consumers: api,
    semantic: 'url',
  }),
  STORAGE_S3_REGION: str('us-east-1', { description: 'S3 region.', consumers: api }),
  STORAGE_S3_BUCKET: str('', { description: 'S3 bucket name.', consumers: api }),
  STORAGE_S3_ACCESS_KEY: str('', { description: 'S3 access key id.', consumers: api }),
  STORAGE_S3_SECRET_KEY: str('', {
    description: 'S3 secret access key.',
    consumers: api,
    secret: true,
  }),
  STORAGE_S3_FORCE_PATH_STYLE: bool(false, {
    description: 'Use path-style S3 URLs (MinIO and most non-AWS servers).',
    consumers: api,
  }),
  STORAGE_MAX_UPLOAD_MB: int(25, {
    description: 'Maximum upload size in megabytes.',
    consumers: api,
    minimum: 1,
  }),
  STORAGE_SIGNED_URL_TTL_SECONDS: int(900, {
    description: 'Lifetime of signed download URLs, in seconds.',
    consumers: api,
    minimum: 1,
  }),
  SMTP_HOST: str('127.0.0.1', {
    description: 'SMTP server hostname.',
    consumers: api,
    required: true,
    semantic: 'hostname',
  }),
  SMTP_PORT: int(1025, {
    description: 'SMTP server port.',
    consumers: api,
    required: true,
    minimum: 1,
    maximum: 65535,
  }),
  SMTP_SECURE: bool(false, { description: 'Implicit TLS (true for port 465).', consumers: api }),
  SMTP_USER: str('', {
    description: 'SMTP user name; empty means no authentication.',
    consumers: api,
  }),
  SMTP_PASSWORD: str('', { description: 'SMTP password.', consumers: api, secret: true }),
  SMTP_FROM_EMAIL: str('no-reply@localhost', {
    description: 'Sender address of platform emails.',
    consumers: api,
    required: true,
    semantic: 'email',
  }),
  SMTP_FROM_NAME: str('Cleft Care EMR', {
    description: 'Sender display name of platform emails.',
    consumers: api,
  }),
  SMTP_TENANT_FALLBACK_TO_PLATFORM: bool(true, {
    description: 'Tenants without their own SMTP settings fall back to the platform SMTP.',
    consumers: api,
  }),
  META_ENABLED: bool(false, {
    description: 'Enable the Meta integrations (Facebook, Instagram, WhatsApp).',
    consumers: api,
  }),
  META_APP_ID: str('', { description: 'Meta app id.', consumers: api }),
  META_APP_SECRET: str('', { description: 'Meta app secret.', consumers: api, secret: true }),
  META_LOGIN_CONFIG_ID: str('', {
    description: 'Facebook Login for Business configuration id.',
    consumers: api,
  }),
  META_WA_EMBEDDED_SIGNUP_CONFIG_ID: str('', {
    description: 'WhatsApp Embedded Signup configuration id.',
    consumers: api,
  }),
  META_WEBHOOK_VERIFY_TOKEN: str('', {
    description: 'Webhook verify token; generated by reconfigure.sh when empty.',
    consumers: api,
    secret: true,
    generated: true,
  }),
  META_GRAPH_VERSION: str('v23.0', {
    description: 'Graph API version.',
    consumers: api,
    semantic: 'graph-version',
  }),
  TRANSLATION_DEFAULT_PROVIDER: oneOf(['none', 'libretranslate', 'deepl', 'llm'], 'none', {
    description: 'Default content translation provider.',
    consumers: api,
  }),
  TRANSLATION_LIBRETRANSLATE_URL: str('http://127.0.0.1:5000', {
    description: 'LibreTranslate server URL.',
    consumers: api,
    semantic: 'url',
  }),
  TRANSLATION_LIBRETRANSLATE_API_KEY: str('', {
    description: 'LibreTranslate API key.',
    consumers: api,
    secret: true,
  }),
  TRANSLATION_DEEPL_API_KEY: str('', {
    description: 'DeepL API key.',
    consumers: api,
    secret: true,
  }),
  TRANSLATION_LLM_BASE_URL: str('', {
    description: 'OpenAI-compatible base URL used by the llm provider.',
    consumers: api,
    semantic: 'url',
  }),
  TRANSLATION_LLM_API_KEY: str('', {
    description: 'API key of the llm provider.',
    consumers: api,
    secret: true,
  }),
  TRANSLATION_LLM_MODEL: str('', {
    description: 'Model name used by the llm provider.',
    consumers: api,
  }),
  AI_ENABLED: bool(false, {
    description: 'Master switch; false mounts no /v1/ai/* routes and hides the AI section.',
    consumers: api,
  }),
  AI_DRIVER: oneOf(['none', 'openai-compatible', 'anthropic'], 'none', {
    description: 'AI provider driver.',
    consumers: api,
  }),
  AI_BASE_URL: str('', {
    description: 'URL of the OpenAI-compatible server.',
    consumers: api,
    semantic: 'url',
  }),
  AI_API_KEY: str('', { description: 'Provider API key.', consumers: api, secret: true }),
  AI_SPEECH_BASE_URL: str('', {
    description: 'Separate OpenAI-compatible speech server; empty uses AI_BASE_URL.',
    consumers: api,
    semantic: 'url',
  }),
  AI_SPEECH_API_KEY: str('', {
    description: 'API key of the speech server; empty uses AI_API_KEY.',
    consumers: api,
    secret: true,
  }),
  AI_CHAT_MODEL: str('', { description: 'Chat model.', consumers: api }),
  AI_VISION_MODEL: str('', {
    description: 'Vision model; empty uses AI_CHAT_MODEL.',
    consumers: api,
  }),
  AI_STT_MODEL: str('', { description: 'Speech-to-text model.', consumers: api }),
  AI_TTS_MODEL: str('', { description: 'Text-to-speech model.', consumers: api }),
  AI_TIMEOUT_MS: int(60000, {
    description: 'Timeout of each provider call, in milliseconds.',
    consumers: api,
    minimum: 1,
  }),
  LOG_CLIENT_ERRORS_ENABLED: bool(true, {
    description: 'Accept client error reports from the panel.',
    consumers: api,
  }),
  SECURITY_SESSION_IDLE_MINUTES: int(60, {
    description: 'Session idle timeout, in minutes.',
    consumers: api,
    minimum: 1,
  }),
  SECURITY_SESSION_ABSOLUTE_HOURS: int(12, {
    description: 'Session absolute lifetime, in hours.',
    consumers: api,
    minimum: 1,
  }),
  SECURITY_LOGIN_MAX_ATTEMPTS: int(5, {
    description: 'Failed login attempts before the account is locked.',
    consumers: api,
    minimum: 1,
  }),
  SECURITY_LOGIN_LOCK_MINUTES: int(15, {
    description: 'Lock duration after too many failed logins, in minutes.',
    consumers: api,
    minimum: 1,
  }),
});

/** Keys still written in `mjolnir.config` and the generated `.env` files. */
export type StaticConfig = Static<typeof ConfigSchema>;
/** What consumers read: the static keys plus the live platform-setting values (see above). */
export type MjolnirConfig = StaticConfig & Static<typeof RuntimeKeysSchema>;
export type RuntimeKey = keyof Static<typeof RuntimeKeysSchema>;
/** Keys served by platform settings, in declaration order. */
export const RUNTIME_KEYS = Object.keys(RuntimeKeysSchema.properties) as RuntimeKey[];
export type ConfigKey = keyof StaticConfig;

/** Ordered list of every key, as declared in the schema. */
export const CONFIG_KEYS = Object.keys(ConfigSchema.properties) as ConfigKey[];

/** Metadata of a key (consumers, secret, generated, semantic). */
export function keyMeta(key: ConfigKey): KeyMeta & { default: unknown; description: string } {
  const schema = ConfigSchema.properties[key] as unknown as TSchema &
    KeyMeta & { description: string };
  return {
    consumers: schema.consumers,
    default: schema.default,
    description: schema.description,
    ...(schema.secret ? { secret: true } : {}),
    ...(schema.generated ? { generated: true } : {}),
    ...(schema.required ? { required: true } : {}),
    ...(schema.semantic ? { semantic: schema.semantic } : {}),
  };
}

/** `true` when the key is a secret at rest (spec §14.6). */
export function isSecretKey(key: string): boolean {
  const schema = (ConfigSchema.properties as Record<string, TSchema | undefined>)[key];
  return schema?.['secret'] === true;
}

/** Keys read by a consumer, in schema order. */
export function keysFor(consumer: Consumer): ConfigKey[] {
  return CONFIG_KEYS.filter((key) => keyMeta(key).consumers.includes(consumer));
}
