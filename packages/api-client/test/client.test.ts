import { describe, expect, it } from 'vitest';

import { createApiClient, isProblem } from '../src/index.js';

function fakeFetch(status: number, body: unknown) {
  const calls: Request[] = [];
  const fetch = async (request: Request): Promise<Response> => {
    calls.push(request);
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
    });
  };
  return { calls, fetch };
}

describe('createApiClient', () => {
  it('sends the CSRF header, the tenant hint and cookies', async () => {
    const { calls, fetch } = fakeFetch(200, { status: 'ok', service: 'api', time: 'now' });
    const client = createApiClient({ baseUrl: 'https://api.example.test', tenant: 'acme', fetch });

    const { data, response } = await client.GET('/health/live');

    expect(response.status).toBe(200);
    expect(data?.status).toBe('ok');
    const request = calls[0];
    expect(request?.url).toBe('https://api.example.test/health/live');
    expect(request?.headers.get('x-requested-with')).toBe('mjolnir');
    expect(request?.headers.get('x-tenant')).toBe('acme');
    expect(request?.credentials).toBe('include');
  });

  it('omits the tenant header outside multi-tenant use', async () => {
    const { calls, fetch } = fakeFetch(200, { status: 'ok', service: 'api', time: 'now' });
    const client = createApiClient({ baseUrl: 'https://api.example.test', fetch });
    await client.GET('/health/live');
    expect(calls[0]?.headers.has('x-tenant')).toBe(false);
  });

  it('returns Problem Details as the typed error', async () => {
    const problem = {
      type: 'https://mjolnir.dev/problems/not_found',
      title: 'Not found',
      status: 404,
      code: 'not_found',
      requestId: 'r1',
    };
    const { fetch } = fakeFetch(404, problem);
    const client = createApiClient({ baseUrl: 'https://api.example.test', fetch });
    const { data, error } = await client.GET('/health/live');
    expect(data).toBeUndefined();
    expect(isProblem(error)).toBe(true);
    expect(error?.code).toBe('not_found');
  });
});
