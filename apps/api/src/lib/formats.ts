/**
 * Registers the `format`s the shared schemas use with TypeBox's `FormatRegistry`, so that
 * `Value.Check`/`Value.Errors` (settings values, task params) accept the same strings Ajv
 * accepts on the routes. The panel keeps an identical table in `lib/forms.ts`.
 */
import { FormatRegistry } from '@sinclair/typebox';

const FORMATS: Record<string, RegExp> = {
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  'date-time': /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/,
  uri: /^[a-z][a-z0-9+.-]*:\S+$/i,
};

export function registerFormats(): void {
  for (const [name, pattern] of Object.entries(FORMATS)) {
    if (!FormatRegistry.Has(name)) FormatRegistry.Set(name, (value) => pattern.test(value));
  }
}

registerFormats();
