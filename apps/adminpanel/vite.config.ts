import { fileURLToPath, URL } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/**
 * The panel is a static SPA (spec §4.3). In development Vite proxies `/api` to the API process
 * (`VITE_DEV_API_PROXY_TARGET`, generated from `SERVICES_API_*`), stripping the prefix like the
 * reverse proxy of the path topology does in production (§4.4).
 */
/** Framework modules that change with dependency bumps, not with panel releases. */
const VENDOR = /\/node_modules\/(?:react|react-dom|scheduler|react-router|@tanstack)\//;

const LOOPBACK_IPS = new Set(['127.0.0.1', '[::1]']);

/**
 * Vite prints `http://127.0.0.1:<port>`, but the panel only works at `APP_URL`: from another host
 * its API calls are cross-site, so CORS rejects the origin and the SameSite session cookie is
 * never set. Page loads on a loopback IP are redirected there; health checks (no
 * `Sec-Fetch-Mode: navigate`) still get the page itself.
 */
function redirectLoopbackIp(appUrl: string | undefined): Plugin {
  return {
    name: 'mjolnir:redirect-loopback-ip',
    configureServer(server) {
      if (!appUrl) return;
      const app = new URL(appUrl);
      if (LOOPBACK_IPS.has(app.hostname)) return;
      server.middlewares.use((req, res, next) => {
        const host = req.headers.host;
        if (req.headers['sec-fetch-mode'] !== 'navigate' || !host) return next();
        if (!LOOPBACK_IPS.has(new URL(`http://${host}`).hostname)) return next();
        res.writeHead(307, { Location: new URL(req.url ?? '/', app.origin).href }).end();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_');
  const port = Number(env.VITE_DEV_PORT) || 5173;
  const proxyTarget = env.VITE_DEV_API_PROXY_TARGET || 'http://127.0.0.1:3000';
  return {
    plugins: [react(), tailwindcss(), redirectLoopbackIp(env.VITE_APP_URL)],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    define: {
      __MJOLNIR_RELEASE__: JSON.stringify(
        process.env.MJOLNIR_RELEASE ?? process.env.npm_package_version ?? '0.0.0',
      ),
    },
    server: {
      port,
      strictPort: true,
      host: '127.0.0.1',
      // Vite's own CORS runs before the proxy and answers `/api` preflights without
      // Allow-Credentials; the API's allow-list decides instead, as behind the production proxy.
      cors: false,
      proxy: {
        '/api': {
          target: proxyTarget,
          changeOrigin: false,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
    preview: { port, strictPort: true },
    build: {
      sourcemap: true,
      rollupOptions: {
        output: {
          // Long-lived vendor chunk so panel releases do not invalidate the framework download.
          manualChunks: (id) => (VENDOR.test(id) ? 'vendor' : undefined),
        },
      },
    },
  };
});
