/**
 * Raised by a driver on a non-2xx or unparsable response, and by the translator when an output
 * fails a guard (lost placeholder, translated glossary term, invented content). Callers treat it
 * as a failed attempt: nothing is stored, the job retries (spec §15.4).
 */
export type TranslationErrorCode =
  | 'provider_error'
  | 'not_configured'
  | 'placeholder_lost'
  | 'glossary_violation'
  | 'output_rejected';

export class TranslationError extends Error {
  override readonly name = 'TranslationError';

  constructor(
    readonly code: TranslationErrorCode,
    readonly provider: string,
    message: string,
    readonly status?: number,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}
