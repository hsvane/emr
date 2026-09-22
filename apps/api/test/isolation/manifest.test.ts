/**
 * Manifest completeness (spec §18.3): every `/v1/*` route the server registers has an entry in
 * the isolation manifest, and every entry points to a real route. Runs on a DB-less server: it
 * only needs the route table, not the data layer.
 */
import { describe, expect, it } from 'vitest';

import { testServer } from '../helpers.js';
import { manifest } from './manifest.js';

const key = (method: string, url: string) => `${method} ${url}`;

describe('isolation manifest', () => {
  it('lists every /v1/* route and nothing else', async () => {
    const t = await testServer({
      META_ENABLED: true,
      META_APP_ID: 'test-app-id',
      META_APP_SECRET: 'test-app-secret',
      // `/v1/ai/*` is mounted only behind the platform switch (server.ts); the manifest lists it.
      AI_ENABLED: true,
    });
    try {
      const registered = t.app.routeTable
        .filter((route) => route.url.startsWith('/v1/'))
        .map((route) => key(route.method, route.url))
        .sort();
      const listed = manifest.map((entry) => key(entry.method, entry.url)).sort();
      expect(listed).toEqual(registered);

      for (const entry of manifest) {
        const route = t.app.routeTable.find(
          (candidate) => candidate.method === entry.method && candidate.url === entry.url,
        );
        // `tenantless` must mirror the route's own opt-out, never the other way round.
        expect(route?.tenant, key(entry.method, entry.url)).toBe(entry.tenantless !== true);
      }
    } finally {
      await t.close();
    }
  });
});
