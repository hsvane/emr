/** Raised by a driver on a non-2xx response or an unparsable one; the caller maps it to `ai_timeout`
 * or an `ai_interactions` failure row (spec §11.7) rather than letting it become an internal error. */
export class AiProviderError extends Error {
  override readonly name = 'AiProviderError';

  constructor(
    readonly provider: string,
    readonly status: number | undefined,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}
