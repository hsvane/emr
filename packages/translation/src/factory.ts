/**
 * Provider selection (spec §15.4): the platform default comes from `TRANSLATION_*`; a tenant
 * overrides it with `translation.provider` (+ `provider_base_url`, `provider_credentials`,
 * `provider_model`) to use its own DeepL account, LibreTranslate or model server.
 */
import { createOpenAiCompatibleDriver } from '@mjolnir/ai';

import { createDeepLProvider } from './drivers/deepl.js';
import { createLibreTranslateProvider } from './drivers/libretranslate.js';
import { createLlmProvider } from './drivers/llm.js';
import { createNoneProvider } from './drivers/none.js';
import type { TranslationFetch, TranslationProvider, TranslationProviderId } from './types.js';

/** The platform `TRANSLATION_*` keys (§5.3), already resolved by `apps/api`. */
export interface TranslationPlatformConfig {
  provider: TranslationProviderId;
  libreTranslateUrl?: string;
  libreTranslateApiKey?: string;
  deeplApiKey?: string;
  llmBaseUrl?: string;
  llmApiKey?: string;
  llmModel?: string;
}

/** The tenant `translation` settings relevant to the driver; credentials already decrypted. */
export interface TranslationTenantSettings {
  provider: 'inherit' | TranslationProviderId;
  baseUrl?: string;
  credentials?: string;
  model?: string;
}

export interface ResolvedTranslationConfig {
  provider: TranslationProviderId;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  /** `platform` when every value comes from `TRANSLATION_*` (operator-trusted, spec §14.5). */
  source: 'platform' | 'tenant';
}

function platformValues(platform: TranslationPlatformConfig, provider: TranslationProviderId) {
  switch (provider) {
    case 'libretranslate':
      return {
        baseUrl: platform.libreTranslateUrl,
        apiKey: platform.libreTranslateApiKey,
        model: undefined,
      };
    case 'deepl':
      return { baseUrl: undefined, apiKey: platform.deeplApiKey, model: undefined };
    case 'llm':
      return { baseUrl: platform.llmBaseUrl, apiKey: platform.llmApiKey, model: platform.llmModel };
    default:
      return { baseUrl: undefined, apiKey: undefined, model: undefined };
  }
}

const present = (value: string | undefined) => (value && value.trim() ? value.trim() : undefined);

/**
 * `inherit` takes the platform provider wholesale. A tenant that names a provider gets its own
 * base URL, key and model where set; the platform's values fill the gaps only when the platform
 * runs that same provider — a tenant never borrows the platform key for a different endpoint.
 */
export function resolveTranslationConfig(
  platform: TranslationPlatformConfig,
  tenant: TranslationTenantSettings,
): ResolvedTranslationConfig {
  const provider = tenant.provider === 'inherit' ? platform.provider : tenant.provider;
  const fromPlatform =
    provider === platform.provider ? platformValues(platform, provider) : undefined;
  const tenantBaseUrl = tenant.provider === 'inherit' ? undefined : present(tenant.baseUrl);
  const tenantKey = tenant.provider === 'inherit' ? undefined : present(tenant.credentials);
  const tenantModel = tenant.provider === 'inherit' ? undefined : present(tenant.model);
  // A tenant URL with the platform key would send the operator's key to the tenant's server.
  const baseUrl = tenantBaseUrl ?? present(fromPlatform?.baseUrl);
  const apiKey = tenantKey ?? (tenantBaseUrl ? undefined : present(fromPlatform?.apiKey));
  const model = tenantModel ?? present(fromPlatform?.model);
  return {
    provider,
    ...(baseUrl ? { baseUrl } : {}),
    ...(apiKey ? { apiKey } : {}),
    ...(model ? { model } : {}),
    source: tenantBaseUrl || tenantKey || tenantModel ? 'tenant' : 'platform',
  };
}

/**
 * The driver for a resolved configuration. A provider missing what it needs (no URL, no key, no
 * model) resolves to `none`: the features hide instead of failing on every call.
 */
export function createTranslationProvider(
  config: ResolvedTranslationConfig,
  fetch: TranslationFetch,
): TranslationProvider {
  switch (config.provider) {
    case 'libretranslate':
      if (!config.baseUrl) return createNoneProvider();
      return createLibreTranslateProvider({
        url: config.baseUrl,
        fetch,
        ...(config.apiKey ? { apiKey: config.apiKey } : {}),
      });
    case 'deepl':
      if (!config.apiKey) return createNoneProvider();
      return createDeepLProvider({
        apiKey: config.apiKey,
        fetch,
        ...(config.baseUrl ? { baseUrl: config.baseUrl } : {}),
      });
    case 'llm': {
      if (!config.baseUrl || !config.model) return createNoneProvider();
      const driver = createOpenAiCompatibleDriver({
        baseUrl: config.baseUrl,
        chatModel: config.model,
        fetch,
        ...(config.apiKey ? { apiKey: config.apiKey } : {}),
      });
      const chat = driver.chat;
      if (!chat) return createNoneProvider();
      return createLlmProvider({
        chat,
        baseUrl: config.baseUrl,
        fetch,
        ...(config.apiKey ? { apiKey: config.apiKey } : {}),
      });
    }
    default:
      return createNoneProvider();
  }
}
