/**
 * Unwraps an `openapi-fetch` result into data or an `ApiError` (spec §10.3, §16.1). Every
 * query and mutation of the panel goes through here so Problem Details are handled once.
 */
import { isProblem, type Problem } from '@mjolnir/api-client';

import { ApiError } from './api.js';

export interface FetchResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

export async function request<T>(promise: Promise<FetchResult<T>>): Promise<T> {
  let result: FetchResult<T>;
  try {
    result = await promise;
  } catch (error) {
    throw error instanceof TypeError ? new NetworkError(error) : error;
  }
  const { data, error, response } = result;
  if (response.ok) return data as T;
  if (isProblem(error)) throw new ApiError(error);
  throw new Error(`unexpected ${response.status} from ${response.url}`);
}

/** The API could not be reached at all (offline, DNS, CORS). */
export class NetworkError extends Error {
  constructor(cause: unknown) {
    super('network error', { cause });
    this.name = 'NetworkError';
  }
}

export function isApiError(error: unknown, code?: string): error is ApiError {
  return error instanceof ApiError && (code === undefined || error.problem.code === code);
}

export function problemOf(error: unknown): Problem | undefined {
  return error instanceof ApiError ? error.problem : undefined;
}

/** i18n key (`errors:<code>`) that describes an error thrown by `request`. */
export function errorKey(error: unknown): string {
  if (error instanceof ApiError) return `errors:${error.problem.code}`;
  if (error instanceof NetworkError || error instanceof TypeError) return 'errors:network_error';
  return 'errors:unknown';
}

/**
 * Field errors of a 422 keyed by field name (`/body/email` → `email`). The messages are already
 * localized by the API from `Accept-Language`.
 */
export function fieldErrorsOf(error: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const problem = problemOf(error);
  for (const item of problem?.errors ?? []) {
    const field = item.path.replace(/^\/(?:body|query|params)\//, '').replace(/\//g, '.');
    if (field && !(field in out)) out[field] = item.message;
  }
  return out;
}
