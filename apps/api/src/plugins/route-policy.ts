/**
 * Startup guard for CLAUDE.md rule 6: every route registered by the API declares a static
 * `permission` or is explicitly `public`, and declares response schemas. Routes served by third
 * party plugins (Swagger UI, CORS preflight) are exempt.
 */
import type { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Permission required by the route (checked from Stage 3 on). */
    permission?: string;
    /** The route is reachable without a session or API key. */
    public?: boolean;
  }
}

const EXEMPT_PREFIXES = ['/docs'];

const routePolicyPlugin: FastifyPluginAsync = async (app) => {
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
  });
};

export default fp(routePolicyPlugin, { name: 'route-policy' });
