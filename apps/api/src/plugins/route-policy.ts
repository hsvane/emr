/**
 * Startup guard for CLAUDE.md rule 6: every route registered by the API declares a static
 * `permission`, needs only a `session`, or is explicitly `public`, and declares response schemas. Routes served by third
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
  /** Any authenticated principal, no specific permission (`/auth/me`, client reports). */
  session: boolean;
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
    /** The route needs an authenticated principal but no specific permission. */
    session?: true;
    /**
     * `false` skips tenant resolution on a scoped route: only for ingestion endpoints the panel
     * calls before it knows its tenant (client reports) and for `/files/<token>`, whose signed
     * token names the tenant. Such a route has no `request.ctx`.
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
    const declared = [hasPermission, Boolean(config.public), Boolean(config.session)].filter(
      Boolean,
    ).length;
    if (declared !== 1) {
      throw new Error(
        `route ${String(route.method)} ${route.url} must declare exactly one of config.permission, config.public or config.session`,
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
        session: Boolean(config.session),
        tenant: config.tenant !== false,
      });
    }
  });
};

export default fp(routePolicyPlugin, { name: 'route-policy' });
