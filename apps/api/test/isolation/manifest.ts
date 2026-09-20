/**
 * Isolation manifest (spec §18.3, CLAUDE.md rule 12): every `/v1/*` route of the API, with the
 * factory that creates the resource the suite will try to reach from another tenant. The suite
 * itself (cross-tenant calls as user and API key, `X-Tenant` mismatch, cache/storage/job prefix
 * checks) arrives in Stage 6 together with sessions and API keys; until then `manifest.test.ts`
 * only proves that no route is missing here.
 */
import type { TestApp } from '../support/app.js';

export interface IsolationEntry {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Route pattern as registered in Fastify (`/v1/users/:id`). */
  url: string;
  /**
   * Creates a resource in tenant A and returns the path parameters (and body, for mutations)
   * the suite will replay from tenant B. `null` for routes without per-resource state.
   */
  factory: ((t: TestApp, tenant: string) => Promise<IsolationFixture>) | null;
  /**
   * The route accepts requests without a resolved tenant (`config.tenant: false`): the suite
   * only checks that nothing it stores is attributed to a tenant it did not name.
   */
  tenantless?: true;
}

export interface IsolationFixture {
  params?: Record<string, string>;
  body?: unknown;
}

export const manifest: IsolationEntry[] = [
  { method: 'GET', url: '/v1/audit', factory: null },
  { method: 'POST', url: '/v1/client-errors', factory: null, tenantless: true },
  { method: 'POST', url: '/v1/client-perf', factory: null, tenantless: true },
];
