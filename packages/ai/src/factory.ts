/**
 * Builds the platform's single `AiDriver` from the resolved `AI_*` config (spec §11.7). The
 * caller — `apps/api` — injects `fetch` (wrapping `safeFetch`, spec §14.5) so this package never
 * touches the network layer or timeout policy directly.
 */
import { createAnthropicDriver } from './drivers/anthropic.js';
import { createNoneDriver } from './drivers/none.js';
import { createOpenAiCompatibleDriver } from './drivers/openai-compatible.js';
import type { AiFetch } from './fetch.js';
import type { AiDriver } from './types.js';

export interface AiDriverConfig {
  driver: 'none' | 'openai-compatible' | 'anthropic';
  baseUrl?: string;
  apiKey?: string;
  speechBaseUrl?: string;
  speechApiKey?: string;
  chatModel?: string;
  visionModel?: string;
  sttModel?: string;
  ttsModel?: string;
  fetch: AiFetch;
}

export function createAiDriver(config: AiDriverConfig): AiDriver {
  switch (config.driver) {
    case 'none':
      return createNoneDriver();
    case 'openai-compatible':
      return createOpenAiCompatibleDriver({
        baseUrl: config.baseUrl ?? '',
        chatModel: config.chatModel ?? '',
        fetch: config.fetch,
        ...(config.apiKey !== undefined ? { apiKey: config.apiKey } : {}),
        ...(config.speechBaseUrl !== undefined ? { speechBaseUrl: config.speechBaseUrl } : {}),
        ...(config.speechApiKey !== undefined ? { speechApiKey: config.speechApiKey } : {}),
        ...(config.visionModel !== undefined ? { visionModel: config.visionModel } : {}),
        ...(config.sttModel !== undefined ? { sttModel: config.sttModel } : {}),
        ...(config.ttsModel !== undefined ? { ttsModel: config.ttsModel } : {}),
      });
    case 'anthropic':
      return createAnthropicDriver({
        apiKey: config.apiKey ?? '',
        chatModel: config.chatModel ?? '',
        fetch: config.fetch,
        ...(config.baseUrl !== undefined ? { baseUrl: config.baseUrl } : {}),
        ...(config.visionModel !== undefined ? { visionModel: config.visionModel } : {}),
      });
    default:
      return createNoneDriver();
  }
}

/** The platform `AI_*` keys (§5.3), already resolved by `apps/api` from `mjolnir.config`. */
export interface AiPlatformConfig {
  driver: 'none' | 'openai-compatible' | 'anthropic';
  baseUrl?: string;
  apiKey?: string;
  speechBaseUrl?: string;
  speechApiKey?: string;
  chatModel?: string;
  visionModel?: string;
  sttModel?: string;
  ttsModel?: string;
}

/**
 * The tenant `ai` settings group (§11.4) relevant to driver construction — `provider_credentials`
 * and `speech_credentials` must already be decrypted by the caller (`packages/crypto`, §14.4).
 */
export interface AiTenantSettings {
  provider: 'inherit' | 'none' | 'openai-compatible' | 'anthropic';
  providerBaseUrl?: string;
  providerCredentials?: string;
  speechBaseUrl?: string;
  speechCredentials?: string;
  models?: { chat?: string; vision?: string; stt?: string; tts?: string };
}

/** The merge of platform and tenant, without the injected `fetch`. */
export type ResolvedAiConfig = Omit<AiDriverConfig, 'fetch'>;

/**
 * Merges the platform config with the tenant's `ai` settings: `ai.provider = 'inherit'` falls back
 * to the platform driver, and each of base URL, credentials and model is the tenant's value when
 * set, otherwise the platform's (spec §11.7). The caller also reads this to report the effective
 * configuration on `GET /v1/ai/status`, so the merge lives in one place.
 */
export function resolveAiConfig(
  platformConfig: AiPlatformConfig,
  tenantSettings: AiTenantSettings,
): ResolvedAiConfig {
  const driver =
    tenantSettings.provider === 'inherit' ? platformConfig.driver : tenantSettings.provider;
  const baseUrl = tenantSettings.providerBaseUrl ?? platformConfig.baseUrl;
  const apiKey = tenantSettings.providerCredentials ?? platformConfig.apiKey;
  const speechBaseUrl = tenantSettings.speechBaseUrl ?? platformConfig.speechBaseUrl;
  const speechApiKey = tenantSettings.speechCredentials ?? platformConfig.speechApiKey;
  const chatModel = tenantSettings.models?.chat ?? platformConfig.chatModel;
  const visionModel = tenantSettings.models?.vision ?? platformConfig.visionModel;
  const sttModel = tenantSettings.models?.stt ?? platformConfig.sttModel;
  const ttsModel = tenantSettings.models?.tts ?? platformConfig.ttsModel;
  return {
    driver,
    ...(baseUrl !== undefined ? { baseUrl } : {}),
    ...(apiKey !== undefined ? { apiKey } : {}),
    ...(speechBaseUrl !== undefined ? { speechBaseUrl } : {}),
    ...(speechApiKey !== undefined ? { speechApiKey } : {}),
    ...(chatModel !== undefined ? { chatModel } : {}),
    ...(visionModel !== undefined ? { visionModel } : {}),
    ...(sttModel !== undefined ? { sttModel } : {}),
    ...(ttsModel !== undefined ? { ttsModel } : {}),
  };
}

/**
 * Resolves the tenant's effective `AiDriver`. This is the entry point `apps/api`'s `ai` module
 * calls per request.
 */
export function createAiProviders(
  platformConfig: AiPlatformConfig,
  tenantSettings: AiTenantSettings,
  fetch: AiFetch,
): AiDriver {
  return createAiDriver({ ...resolveAiConfig(platformConfig, tenantSettings), fetch });
}
