/**
 * Startup guard for CLAUDE.md rule 6: every route registered by the API declares a static
 * `permission` or is explicitly `public`, and declares response schemas. Routes served by third
 * party plugins (Swagger UI, CORS preflight) are exempt. The routes that pass the guard are kept in
 * `app.routeTable` so that the isolation suite (spec §18.3) can prove its manifest complete.
 */
import type { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';

/** One row per route of ours, as seen by the `onRoute` hook. */
export interface RouteTableEntry {
  method: string;
  url: string;
  permission: string | null;
  public: boolean;
  tenant: boolean;
}

declare module 'fastify' {
  interface FastifyInstance {
    routeTable: RouteTableEntry[];
  }
  interface FastifyContextConfig {
    /** Permission required by the route (checked from Stage 3 on). */
    permission?: string;
    /** The route is reachable without a session or API key. */
    public?: boolean;
    /**
     * `false` skips tenant resolution on a `/v1/*` route: only for ingestion endpoints the panel
     * calls before it knows its tenant (client reports). Such a route has no `request.ctx`.
     */
    tenant?: false;
  }
}

const EXEMPT_PREFIXES = ['/docs'];

const routePolicyPlugin: FastifyPluginAsync = async (app) => {
  const table: RouteTableEntry[] = [];
  app.decorate('routeTable', table);
  app.addHook('onRoute', (route) => {
    // CORS preflight routes come from @fastify/cors and never reach a handler of ours.
    if (route.method === 'OPTIONS') return;
    if (
      EXEMPT_PREFIXES.some((prefix) => route.url === prefix || route.url.startsWith(`${prefix}/`))
    ) {
      return;
    }
    const config = route.config ?? {};
    const hasPermission = typeof config.permission === 'string' && config.permission.length > 0;
    if (hasPermission === Boolean(config.public)) {
      throw new Error(
        `route ${String(route.method)} ${route.url} must declare exactly one of config.permission or config.public`,
      );
    }
    if (!route.schema?.response) {
      throw new Error(`route ${String(route.method)} ${route.url} must declare response schemas`);
    }
    for (const method of Array.isArray(route.method) ? route.method : [route.method]) {
      // Fastify adds HEAD to every GET; it is the same handler and not a route of its own.
      if (method === 'HEAD') continue;
      table.push({
        method,
        url: route.url,
        permission: hasPermission ? (config.permission as string) : null,
        public: Boolean(config.public),
        tenant: config.tenant !== false,
      });
    }
  });
};

export default fp(routePolicyPlugin, { name: 'route-policy' });
