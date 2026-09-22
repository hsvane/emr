/**
 * Settings registry (spec §11.4). Settings are declared in code; values live in the `settings`
 * table of each database as JSON, validated by the declared schema on write. The panel renders
 * its settings pages from this registry (labels and help from `settings.<key>.label|help`).
 *
 * Stage 2 declared the day-one keys and seeds their defaults, Stage 4 the read/write API and
 * the `perf.*` group, Stage 5 the `jobs.*` group; Stage 12 adds `ai.*`.
 */
import { type Static, type TSchema, Type } from '@sinclair/typebox';

import type { Permission } from './permissions.js';

export type SettingScope = 'platform' | 'tenant';

export interface SettingDefinition<T extends TSchema = TSchema> {
  key: string;
  scope: SettingScope;
  schema: T;
  default: Static<T>;
  /** Encrypted at rest and returned masked by the API. */
  secret: boolean;
  /** Permission required to change the value. */
  permission: Permission;
  /** Panel page the setting is rendered on. */
  group: string;
  /** The API or worker must restart for a change to take effect. */
  restartRequired: boolean;
  /** Written by the system only (e.g. `email.smtp.verified_at`); the API refuses `PUT`. */
  readonly?: boolean;
}

const registry = new Map<string, SettingDefinition>();

export function defineSetting<T extends TSchema>(
  definition: SettingDefinition<T>,
): SettingDefinition<T> {
  if (registry.has(definition.key)) {
    throw new Error(`setting "${definition.key}" is already defined`);
  }
  registry.set(definition.key, definition as SettingDefinition);
  return definition;
}

/** Every declared setting, in declaration order. */
export function allSettings(): readonly SettingDefinition[] {
  return [...registry.values()];
}

export function settingsForScope(scope: SettingScope): readonly SettingDefinition[] {
  return allSettings().filter((setting) => setting.scope === scope);
}

export function getSetting(key: string): SettingDefinition | undefined {
  return registry.get(key);
}

const tenant = (permission: Permission = 'settings.write') => ({
  scope: 'tenant' as const,
  permission,
});
const platform = { scope: 'platform' as const, permission: 'platform.settings.write' as const };

const Locale = Type.String({ minLength: 2, maxLength: 10 });
const Timezone = Type.String({ minLength: 1, maxLength: 64 });
const OptionalString = Type.Union([Type.String(), Type.Null()]);

// --- general ------------------------------------------------------------------------------

defineSetting({
  key: 'general.name',
  ...tenant(),
  schema: Type.String({ minLength: 1, maxLength: 120 }),
  default: 'Mjolnir',
  secret: false,
  group: 'general',
  restartRequired: false,
});
defineSetting({
  key: 'general.default_locale',
  ...tenant(),
  schema: Locale,
  default: 'en',
  secret: false,
  group: 'general',
  restartRequired: false,
});
defineSetting({
  key: 'general.timezone',
  ...tenant(),
  schema: Timezone,
  default: 'UTC',
  secret: false,
  group: 'general',
  restartRequired: false,
});

// --- security -----------------------------------------------------------------------------

export const MfaPolicy = Type.Union([
  Type.Literal('optional'),
  Type.Literal('required_admins'),
  Type.Literal('required_all'),
]);
export type MfaPolicy = Static<typeof MfaPolicy>;

defineSetting({
  key: 'security.mfa_policy',
  ...tenant(),
  schema: MfaPolicy,
  default: 'optional',
  secret: false,
  group: 'security',
  restartRequired: false,
});
defineSetting({
  key: 'security.impersonation_enabled',
  ...tenant(),
  schema: Type.Boolean(),
  default: true,
  secret: false,
  group: 'security',
  restartRequired: false,
});
defineSetting({
  key: 'security.support_access_role',
  ...tenant(),
  schema: Type.String({ minLength: 1, maxLength: 64 }),
  default: 'admin',
  secret: false,
  group: 'security',
  restartRequired: false,
});
defineSetting({
  key: 'security.impersonation_max_minutes',
  ...tenant(),
  schema: Type.Integer({ minimum: 5, maximum: 24 * 60 }),
  default: 60,
  secret: false,
  group: 'security',
  restartRequired: false,
});
defineSetting({
  key: 'security.mfa_whatsapp_fallback_to_platform',
  ...tenant(),
  schema: Type.Boolean(),
  default: true,
  secret: false,
  group: 'security',
  restartRequired: false,
});

// --- email --------------------------------------------------------------------------------

defineSetting({
  key: 'email.smtp.host',
  ...tenant('email.manage'),
  schema: OptionalString,
  default: null,
  secret: false,
  group: 'email',
  restartRequired: false,
});
defineSetting({
  key: 'email.smtp.port',
  ...tenant('email.manage'),
  schema: Type.Union([Type.Integer({ minimum: 1, maximum: 65535 }), Type.Null()]),
  default: null,
  secret: false,
  group: 'email',
  restartRequired: false,
});
defineSetting({
  key: 'email.smtp.secure',
  ...tenant('email.manage'),
  schema: Type.Boolean(),
  default: false,
  secret: false,
  group: 'email',
  restartRequired: false,
});
defineSetting({
  key: 'email.smtp.user',
  ...tenant('email.manage'),
  schema: OptionalString,
  default: null,
  secret: false,
  group: 'email',
  restartRequired: false,
});
defineSetting({
  key: 'email.smtp.password',
  ...tenant('email.manage'),
  schema: OptionalString,
  default: null,
  secret: true,
  group: 'email',
  restartRequired: false,
});
defineSetting({
  key: 'email.smtp.from_email',
  ...tenant('email.manage'),
  schema: OptionalString,
  default: null,
  secret: false,
  group: 'email',
  restartRequired: false,
});
defineSetting({
  key: 'email.smtp.from_name',
  ...tenant('email.manage'),
  schema: OptionalString,
  default: null,
  secret: false,
  group: 'email',
  restartRequired: false,
});
defineSetting({
  key: 'email.smtp.verified_at',
  ...tenant('email.manage'),
  schema: OptionalString,
  default: null,
  secret: false,
  group: 'email',
  restartRequired: false,
  readonly: true,
});
defineSetting({
  key: 'email.fallback_to_platform',
  ...tenant('email.manage'),
  schema: Type.Boolean(),
  default: true,
  secret: false,
  group: 'email',
  restartRequired: false,
});

// --- files / audit ------------------------------------------------------------------------

defineSetting({
  key: 'files.max_upload_mb',
  ...tenant(),
  schema: Type.Integer({ minimum: 1, maximum: 1024 }),
  default: 25,
  secret: false,
  group: 'files',
  restartRequired: false,
});
defineSetting({
  key: 'audit.retention_days',
  ...tenant(),
  schema: Type.Integer({ minimum: 30, maximum: 3650 }),
  default: 365,
  secret: false,
  group: 'audit',
  restartRequired: false,
});

// --- translation --------------------------------------------------------------------------

/** `inherit` uses the platform `TRANSLATION_DEFAULT_PROVIDER` (spec §15.4). */
export const TranslationProviderSetting = Type.Union([
  Type.Literal('inherit'),
  Type.Literal('none'),
  Type.Literal('libretranslate'),
  Type.Literal('deepl'),
  Type.Literal('llm'),
]);
export const TranslationMode = Type.Union([
  Type.Literal('off'),
  Type.Literal('on_demand'),
  Type.Literal('eager'),
]);
export type TranslationProviderSetting = Static<typeof TranslationProviderSetting>;
export type TranslationMode = Static<typeof TranslationMode>;
/** `translation.allowed_entities` value that allows every registered entity type. */
export const ALL_TRANSLATABLE_ENTITIES = '*';

defineSetting({
  key: 'translation.provider',
  ...tenant(),
  schema: TranslationProviderSetting,
  default: 'inherit',
  secret: false,
  group: 'translation',
  restartRequired: false,
});
/** A tenant's own LibreTranslate, OpenAI-compatible server or DeepL proxy; must be public (§14.5). */
defineSetting({
  key: 'translation.provider_base_url',
  ...tenant(),
  schema: Type.String(),
  default: '',
  secret: false,
  group: 'translation',
  restartRequired: false,
});
/** Step-up on write (spec §9.5). */
defineSetting({
  key: 'translation.provider_credentials',
  ...tenant(),
  schema: OptionalString,
  default: null,
  secret: true,
  group: 'translation',
  restartRequired: false,
});
/** Model of the `llm` provider when the tenant runs its own. */
defineSetting({
  key: 'translation.provider_model',
  ...tenant(),
  schema: Type.String(),
  default: '',
  secret: false,
  group: 'translation',
  restartRequired: false,
});
defineSetting({
  key: 'translation.mode',
  ...tenant(),
  schema: TranslationMode,
  default: 'on_demand',
  secret: false,
  group: 'translation',
  restartRequired: false,
});
defineSetting({
  key: 'translation.target_locales',
  ...tenant(),
  schema: Type.Array(Locale),
  default: [],
  secret: false,
  group: 'translation',
  restartRequired: false,
});
defineSetting({
  key: 'translation.glossary',
  ...tenant(),
  schema: Type.Record(Type.String(), Type.String()),
  default: {},
  secret: false,
  group: 'translation',
  restartRequired: false,
});
/** Entity types whose text may be sent to the provider (`message`, `contact`); `*` = all. */
defineSetting({
  key: 'translation.allowed_entities',
  ...tenant(),
  schema: Type.Array(Type.String({ minLength: 1, maxLength: 64 })),
  default: [ALL_TRANSLATABLE_ENTITIES],
  secret: false,
  group: 'translation',
  restartRequired: false,
});

// --- inbox / publishing -------------------------------------------------------------------

defineSetting({
  key: 'inbox.auto_assign',
  ...tenant(),
  schema: Type.Boolean(),
  default: false,
  secret: false,
  group: 'inbox',
  restartRequired: false,
});
/** Per-tenant outbound cap for WhatsApp, enforced with `RateLimitStore` (spec §13.6). */
defineSetting({
  key: 'messaging.outbound_rate_limit_whatsapp',
  ...tenant(),
  schema: Type.Integer({ minimum: 1 }),
  default: 80,
  secret: false,
  group: 'inbox',
  restartRequired: false,
});
/** Per-tenant outbound cap for Messenger and Instagram, lower than WhatsApp's (spec §13.6). */
defineSetting({
  key: 'messaging.outbound_rate_limit_messenger',
  ...tenant(),
  schema: Type.Integer({ minimum: 1 }),
  default: 20,
  secret: false,
  group: 'inbox',
  restartRequired: false,
});
defineSetting({
  key: 'publishing.default_timezone',
  ...tenant(),
  schema: Timezone,
  default: 'UTC',
  secret: false,
  group: 'publishing',
  restartRequired: false,
});

// --- performance (§17.5) ------------------------------------------------------------------

/** Default thresholds of the performance stream; `perf.*` settings override them at runtime. */
export const PERF_DEFAULTS = {
  slow_query_ms: 500,
  slow_request_ms: 2000,
  slow_job_ms: 60_000,
  slow_page_ms: 3000,
  slow_outbound_ms: 5000,
  ai_slow_ms: 20_000,
  ai_max_tokens: 8000,
} as const;

export type PerfThresholdKey = keyof typeof PERF_DEFAULTS;

for (const [name, value] of Object.entries(PERF_DEFAULTS)) {
  defineSetting({
    key: `perf.${name}`,
    ...platform,
    schema: Type.Integer({ minimum: 1, maximum: 86_400_000 }),
    default: value,
    secret: false,
    group: 'performance',
    restartRequired: false,
  });
}

// --- jobs (§12.6) ---------------------------------------------------------------------------

/** Defaults of the `jobs.*` platform settings; the scheduler and the task routes read them. */
export const JOBS_DEFAULTS = {
  history_retention_days: 30,
  tenant_max_scheduled_tasks: 20,
  tenant_min_interval_minutes: 5,
} as const;

defineSetting({
  key: 'jobs.history_retention_days',
  ...platform,
  schema: Type.Integer({ minimum: 1, maximum: 3650 }),
  default: JOBS_DEFAULTS.history_retention_days,
  secret: false,
  group: 'jobs',
  restartRequired: false,
});
defineSetting({
  key: 'jobs.tenant_max_scheduled_tasks',
  ...platform,
  schema: Type.Integer({ minimum: 0, maximum: 1000 }),
  default: JOBS_DEFAULTS.tenant_max_scheduled_tasks,
  secret: false,
  group: 'jobs',
  restartRequired: false,
});
defineSetting({
  key: 'jobs.tenant_min_interval_minutes',
  ...platform,
  schema: Type.Integer({ minimum: 1, maximum: 1440 }),
  default: JOBS_DEFAULTS.tenant_min_interval_minutes,
  secret: false,
  group: 'jobs',
  restartRequired: false,
});

// `platform` is referenced by later stages (`ai.*`); keep the helper exported so the
// declarations stay uniform.
export const platformScope = platform;

// --- ai (§11.7) ---------------------------------------------------------------------------

const AiProvider = Type.Union([
  Type.Literal('inherit'),
  Type.Literal('none'),
  Type.Literal('openai-compatible'),
  Type.Literal('anthropic'),
]);
const AiFeature = Type.Union([
  Type.Literal('vision'),
  Type.Literal('stt'),
  Type.Literal('tts'),
  Type.Literal('agent'),
]);
const AiStorePayloads = Type.Union([
  Type.Literal('full'),
  Type.Literal('redacted'),
  Type.Literal('none'),
]);

const AiModels = Type.Object({
  chat: Type.Optional(Type.String()),
  vision: Type.Optional(Type.String()),
  stt: Type.Optional(Type.String()),
  tts: Type.Optional(Type.String()),
});

/** Value types of the `ai` group; the runner reads the settings through them (spec §11.7). */
export type AiProvider = Static<typeof AiProvider>;
export type AiFeature = Static<typeof AiFeature>;
export type AiStorePayloads = Static<typeof AiStorePayloads>;
export type AiModels = Static<typeof AiModels>;

defineSetting({
  key: 'ai.enabled',
  ...tenant('ai.manage'),
  schema: Type.Boolean(),
  default: false,
  secret: false,
  group: 'ai',
  restartRequired: false,
});
defineSetting({
  key: 'ai.provider',
  ...tenant('ai.manage'),
  schema: AiProvider,
  default: 'inherit',
  secret: false,
  group: 'ai',
  restartRequired: false,
});
defineSetting({
  key: 'ai.provider_base_url',
  ...tenant('ai.manage'),
  schema: Type.String(),
  default: '',
  secret: false,
  group: 'ai',
  restartRequired: false,
});
/** Step-up on write (spec §9.5); the SSRF-relevant host is `ai.provider_base_url`, not this key. */
defineSetting({
  key: 'ai.provider_credentials',
  ...tenant('ai.manage'),
  schema: Type.String(),
  default: '',
  secret: true,
  group: 'ai',
  restartRequired: false,
});
defineSetting({
  key: 'ai.speech_base_url',
  ...tenant('ai.manage'),
  schema: Type.String(),
  default: '',
  secret: false,
  group: 'ai',
  restartRequired: false,
});
defineSetting({
  key: 'ai.speech_credentials',
  ...tenant('ai.manage'),
  schema: Type.String(),
  default: '',
  secret: true,
  group: 'ai',
  restartRequired: false,
});
defineSetting({
  key: 'ai.models',
  ...tenant('ai.manage'),
  schema: AiModels,
  default: {},
  secret: false,
  group: 'ai',
  restartRequired: false,
});
defineSetting({
  key: 'ai.features',
  ...tenant('ai.manage'),
  schema: Type.Array(AiFeature),
  default: [],
  secret: false,
  group: 'ai',
  restartRequired: false,
});
defineSetting({
  key: 'ai.agent.allowed_task_types',
  ...tenant('ai.manage'),
  schema: Type.Array(Type.String()),
  default: [],
  secret: false,
  group: 'ai',
  restartRequired: false,
});
defineSetting({
  key: 'ai.agent.require_confirmation',
  ...tenant('ai.manage'),
  schema: Type.Boolean(),
  default: true,
  secret: false,
  group: 'ai',
  restartRequired: false,
});
defineSetting({
  key: 'ai.sync_timeout_ms',
  ...tenant('ai.manage'),
  schema: Type.Integer({ minimum: 1000, maximum: 300_000 }),
  default: 30_000,
  secret: false,
  group: 'ai',
  restartRequired: false,
});
/** `0` = unlimited (spec §11.7). */
defineSetting({
  key: 'ai.monthly_token_budget',
  ...tenant('ai.manage'),
  schema: Type.Integer({ minimum: 0 }),
  default: 0,
  secret: false,
  group: 'ai',
  restartRequired: false,
});
defineSetting({
  key: 'ai.store_payloads',
  ...tenant('ai.manage'),
  schema: AiStorePayloads,
  default: 'redacted',
  secret: false,
  group: 'ai',
  restartRequired: false,
});
defineSetting({
  key: 'ai.retention_days',
  ...tenant('ai.manage'),
  schema: Type.Integer({ minimum: 1, maximum: 3650 }),
  default: 90,
  secret: false,
  group: 'ai',
  restartRequired: false,
});
defineSetting({
  key: 'ai.learning.auto_lessons',
  ...tenant('ai.manage'),
  schema: Type.Boolean(),
  default: false,
  secret: false,
  group: 'ai',
  restartRequired: false,
});
defineSetting({
  key: 'ai.learning.few_shot_examples',
  ...tenant('ai.manage'),
  schema: Type.Integer({ minimum: 0, maximum: 20 }),
  default: 0,
  secret: false,
  group: 'ai',
  restartRequired: false,
});
