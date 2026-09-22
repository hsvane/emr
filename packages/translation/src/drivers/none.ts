import { TranslationError } from '../errors.js';
import type { TranslationProvider } from '../types.js';

/** `none`: translation features are hidden; a call that still arrives here is refused. */
export function createNoneProvider(): TranslationProvider {
  return {
    id: 'none',
    supportsGlossary: false,
    async translate() {
      throw new TranslationError('not_configured', 'none', 'no translation provider is configured');
    },
    async supportedLocales() {
      return [];
    },
    async healthcheck() {
      return false;
    },
  };
}
