/**
 * The tenant's translation setup (spec §15.4): its `translation.*` settings, the effective
 * provider (platform `TRANSLATION_*` with the tenant override) and the outbound HTTP seam.
 */
import type { MjolnirConfig } from '@mjolnir/config';
import {
  ALL_TRANSLATABLE_ENTITIES,
  type TranslationFeatures,
  type TranslationMode,
  type TranslationProviderSetting,
} from '@mjolnir/schemas';
import {
  createTranslationProvider,
  createTranslator,
  resolveTranslationConfig,
  type ResolvedTranslationConfig,
  type TranslationFetch,
  type TranslationPlatformConfig,
  type Translator,
} from '@mjolnir/translation';

import { blankToUndefined } from '../../lib/ai.js';
import type { RequestContext } from '../../lib/context.js';
import { safeFetch, type SafeFetchOptions } from '../../lib/safe-fetch.js';

/** Provider calls get this long, including redirects; a message or note is short. */
const PROVIDER_TIMEOUT_MS = 30_000;

export interface TranslationSettings {
  provider: TranslationProviderSetting;
  baseUrl: string | undefined;
  credentials: string | undefined;
  model: string | undefined;
  mode: TranslationMode;
  targetLocales: string[];
  glossary: Record<string, string>;
  allowedEntities: string[];
}

const MODES: readonly TranslationMode[] = ['off', 'on_demand', 'eager'];

export async function readTranslationSettings(ctx: RequestContext): Promise<TranslationSettings> {
  const get = ctx.settings.get.bind(ctx.settings);
  const mode = (await get<TranslationMode>('translation.mode')) ?? 'on_demand';
  return {
    provider: (await get<TranslationProviderSetting>('translation.provider')) ?? 'inherit',
    baseUrl: blankToUndefined(await get<string>('translation.provider_base_url')),
    credentials: blankToUndefined(await get<string | null>('translation.provider_credentials')),
    model: blankToUndefined(await get<string>('translation.provider_model')),
    // A value the registry no longer knows reads as the default rather than breaking every read.
    mode: MODES.includes(mode) ? mode : 'on_demand',
    targetLocales: (await get<string[]>('translation.target_locales')) ?? [],
    glossary: (await get<Record<string, string>>('translation.glossary')) ?? {},
    allowedEntities: (await get<string[]>('translation.allowed_entities')) ?? [
      ALL_TRANSLATABLE_ENTITIES,
    ],
  };
}

export function isEntityAllowed(settings: TranslationSettings, entityType: string): boolean {
  return (
    settings.allowedEntities.includes(ALL_TRANSLATABLE_ENTITIES) ||
    settings.allowedEntities.includes(entityType)
  );
}

export function platformTranslationConfig(config: MjolnirConfig): TranslationPlatformConfig {
  return {
    provider: config.TRANSLATION_DEFAULT_PROVIDER,
    libreTranslateUrl: config.TRANSLATION_LIBRETRANSLATE_URL,
    libreTranslateApiKey: config.TRANSLATION_LIBRETRANSLATE_API_KEY,
    deeplApiKey: config.TRANSLATION_DEEPL_API_KEY,
    llmBaseUrl: config.TRANSLATION_LLM_BASE_URL,
    llmApiKey: config.TRANSLATION_LLM_API_KEY,
    llmModel: config.TRANSLATION_LLM_MODEL,
  };
}

function hostOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}

/**
 * Hosts that may resolve to a private or loopback address: the operator's own LibreTranslate or
 * model server from `TRANSLATION_*` (the compose default is `127.0.0.1:5000`). They are allowed
 * only for a configuration that came entirely from the platform — `safeFetch` allow-lists by host
 * name, not port, so a tenant URL on the same host could otherwise reach any internal service.
 */
export function allowHostsFor(
  config: MjolnirConfig,
  resolved: ResolvedTranslationConfig,
): string[] {
  if (resolved.source !== 'platform') return [];
  return [
    hostOf(config.TRANSLATION_LIBRETRANSLATE_URL),
    hostOf(config.TRANSLATION_LLM_BASE_URL),
  ].filter((host): host is string => host !== undefined);
}

/** Every provider call goes through `safeFetch` (hard rule 14, spec §14.5). */
export function translationFetch(allowHosts: string[]): TranslationFetch {
  return (url, init) =>
    safeFetch(url, {
      method: init.method,
      headers: init.headers,
      timeoutMs: PROVIDER_TIMEOUT_MS,
      allowHosts,
      // Structural `FormData`/`Uint8Array` of the shared fetch type, same runtime objects.
      ...(init.body !== undefined
        ? { body: init.body as unknown as NonNullable<SafeFetchOptions['body']> }
        : {}),
      ...(init.signal !== undefined ? { signal: init.signal } : {}),
    });
}

export interface TenantTranslator {
  settings: TranslationSettings;
  resolved: ResolvedTranslationConfig;
  translator: Translator;
}

/** The tenant's effective translator; its provider is `none` when nothing usable is configured. */
export async function tenantTranslator(
  ctx: RequestContext,
  config: MjolnirConfig,
  settings?: TranslationSettings,
): Promise<TenantTranslator> {
  const current = settings ?? (await readTranslationSettings(ctx));
  const resolved = resolveTranslationConfig(platformTranslationConfig(config), {
    provider: current.provider,
    ...(current.baseUrl ? { baseUrl: current.baseUrl } : {}),
    ...(current.credentials ? { credentials: current.credentials } : {}),
    ...(current.model ? { model: current.model } : {}),
  });
  const provider = createTranslationProvider(
    resolved,
    translationFetch(allowHostsFor(config, resolved)),
  );
  return { settings: current, resolved, translator: createTranslator(provider) };
}

/**
 * What `/auth/me` reports and the panel gates on (acceptance: `mode = off`, or `none` at platform
 * level with no tenant override, hides every control and enqueues nothing).
 */
export async function translationFeatures(
  ctx: RequestContext,
  config: MjolnirConfig,
): Promise<TranslationFeatures> {
  const { settings, translator } = await tenantTranslator(ctx, config);
  return {
    enabled: settings.mode !== 'off' && translator.provider.id !== 'none',
    mode: settings.mode,
    targetLocales: settings.targetLocales,
  };
}
