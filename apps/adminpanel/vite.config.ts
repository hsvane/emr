import { fileURLToPath, URL } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

/**
 * The panel is a static SPA (spec §4.3). In development Vite proxies `/api` to the API process
 * (`VITE_DEV_API_PROXY_TARGET`, generated from `SERVICES_API_*`), stripping the prefix like the
 * reverse proxy of the path topology does in production (§4.4).
 */
/** Framework modules that change with dependency bumps, not with panel releases. */
const VENDOR = /\/node_modules\/(?:react|react-dom|scheduler|react-router|@tanstack)\//;

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_');
  const port = Number(env.VITE_DEV_PORT) || 5173;
  const proxyTarget = env.VITE_DEV_API_PROXY_TARGET || 'http://127.0.0.1:3000';
  return {
    plugins: [react(), tailwindcss()],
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
