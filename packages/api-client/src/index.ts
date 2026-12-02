/**
 * Typed client for the Cleft Care EMR API (spec §10.4, §16.1).
 *
 * The types come from `src/generated/schema.d.ts`, produced by `pnpm openapi:emit` from the
 * OpenAPI document the API emits. The factory configures everything a browser or a script needs
 * to talk to the API: the CSRF header of §14.2, the tenant hint of §6.3 and cookie credentials.
 */
import createClient, { type Client, type ClientOptions, type Middleware } from 'openapi-fetch';

import type { components, paths } from './generated/schema.js';

export type { components, operations, paths } from './generated/schema.js';

/** Problem Details body every error response carries (spec §10.3). */
export type Problem = components['schemas']['Problem'];

/** Header required on every state-changing request (spec §14.2). */
export const REQUESTED_WITH_HEADER = 'X-Requested-With';
export const REQUESTED_WITH_VALUE = 'mjolnir';
/** Tenant hint validated against the session (spec §6.3); never an authorization input. */
export const TENANT_HEADER = 'X-Tenant';
/** Request id echoed by the API on every response (spec §10.5). */
export const REQUEST_ID_HEADER = 'X-Request-Id';

export interface ApiClientOptions {
  /** Origin (and prefix) the routes are mounted on, e.g. `https://api.example.com` or `/api`. */
  baseUrl: string;
  /** Tenant slug sent as `X-Tenant` (multi-tenant mode, path/subdomain agnostic). */
  tenant?: string | undefined;
  /** Custom `fetch` (tests, Node scripts). Defaults to the global one. */
  fetch?: ClientOptions['fetch'];
  /** Extra headers merged into every request. */
  headers?: Record<string, string>;
}

export type ApiClient = Client<paths>;

/** True when `body` is a Problem Details object as the API produces it. */
export function isProblem(body: unknown): body is Problem {
  return (
    typeof body === 'object' &&
    body !== null &&
    typeof (body as Problem).code === 'string' &&
    typeof (body as Problem).status === 'number'
  );
}

/** Creates a typed client bound to one API origin (and optionally one tenant). */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const headers: Record<string, string> = {
    [REQUESTED_WITH_HEADER]: REQUESTED_WITH_VALUE,
    ...(options.tenant ? { [TENANT_HEADER]: options.tenant } : {}),
    ...options.headers,
  };
  const client = createClient<paths>({
    baseUrl: options.baseUrl,
    credentials: 'include',
    headers,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  return client;
}

/** Middleware hook type re-exported for consumers that add their own (auth refresh, tracing). */
export type ApiMiddleware = Middleware;
