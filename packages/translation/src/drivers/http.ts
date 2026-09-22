import { TranslationError } from '../errors.js';
import type { TranslationFetch } from '../types.js';

/** Trailing slashes off, so `${base}/translate` never doubles one. */
export function trimBase(url: string): string {
  return url.replace(/\/+$/, '');
}

/**
 * One JSON request. Errors carry the status only, never the response body: a provider may echo
 * the text back, and the error ends up in logs and dead letters (spec §15.4 privacy).
 */
export async function requestJson<T>(
  provider: string,
  fetch: TranslationFetch,
  url: string,
  init: {
    method: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: unknown;
    signal?: AbortSignal;
  },
): Promise<T> {
  let response;
  try {
    response = await fetch(url, {
      method: init.method,
      headers: {
        accept: 'application/json',
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...init.headers,
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      ...(init.signal ? { signal: init.signal } : {}),
    });
  } catch (err) {
    throw new TranslationError(
      'provider_error',
      provider,
      `${provider} request failed`,
      undefined,
      {
        cause: err,
      },
    );
  }
  if (!response.ok) {
    throw new TranslationError(
      'provider_error',
      provider,
      `${provider} answered ${response.status}`,
      response.status,
    );
  }
  try {
    return (await response.json()) as T;
  } catch (err) {
    throw new TranslationError(
      'provider_error',
      provider,
      `${provider} sent invalid JSON`,
      response.status,
      {
        cause: err,
      },
    );
  }
}
