/**
 * The one API client of the panel (spec §16.1): bound to `VITE_API_URL` and to the tenant hint
 * of the current location. `Accept-Language` follows the active locale (see `src/i18n`).
 */
import { createApiClient, type ApiClient, type Problem } from '@mjolnir/api-client';

import { env } from './env.js';
import { resolveTenantLocation, type TenantLocation } from './tenancy.js';

export const tenantLocation: TenantLocation = resolveTenantLocation({
  ...env.tenancy,
  hostname: window.location.hostname,
  pathname: window.location.pathname,
});

let acceptLanguage = env.locales.default as string;

export function setAcceptLanguage(locale: string): void {
  acceptLanguage = locale;
}

export const api: ApiClient = createApiClient({
  baseUrl: env.apiUrl,
  tenant: tenantLocation.slug || undefined,
});

api.use({
  onRequest({ request }) {
    request.headers.set('Accept-Language', acceptLanguage);
    return request;
  },
});

/** Error thrown by query functions when the API answers with a Problem Details body. */
export class ApiError extends Error {
  readonly problem: Problem;

  constructor(problem: Problem) {
    super(problem.title);
    this.name = 'ApiError';
    this.problem = problem;
  }
}

export type { Problem };
