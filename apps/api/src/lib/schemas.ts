/**
 * Schema helpers shared by every route (spec §10.2, §10.3). Domain schemas move to
 * `packages/schemas` from Stage 2 on; what lives here is API plumbing only.
 */
import { Type, type Static, type TSchema, type TUnsafe } from '@sinclair/typebox';

import { type Problem } from './problem.js';

/**
 * `$ref` to a schema registered with `app.addSchema(schema)`. Shared schemas are validated once,
 * emitted as OpenAPI components (so the typed client names them) and keep their static type.
 */
export function ref<T extends TSchema>(schema: T): TUnsafe<Static<T>> {
  if (typeof schema.$id !== 'string') throw new Error('ref() needs a schema with an $id');
  return Type.Unsafe<Static<T>>({ $ref: `${schema.$id}#` });
}

/** Reference to the shared `Problem` schema registered with `app.addSchema(Problem)`. */
export const ProblemRef = Type.Unsafe<Problem>({ $ref: 'Problem#' });

/** Error responses every route documents; the error handler serializes them from `Problem`. */
export const errorResponses = {
  '4xx': ProblemRef,
  '5xx': ProblemRef,
} as const;

/** Empty success response. */
export const NoContent = Type.Null({ description: 'No content' });

/** `Date` columns leave the API as ISO-8601 strings (`Timestamp`). */
export const iso = (date: Date): string => date.toISOString();
export const isoOrNull = (date: Date | null): string | null => (date ? date.toISOString() : null);
