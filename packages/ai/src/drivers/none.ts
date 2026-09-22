import type { AiDriver } from '../types.js';

/** No provider configured: every capability is unsupported (spec §11.7). */
export function createNoneDriver(): AiDriver {
  return {
    name: 'none',
    supports: { chat: false, vision: false, stt: false, tts: false, tools: false },
  };
}
