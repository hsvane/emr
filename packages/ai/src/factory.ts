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
