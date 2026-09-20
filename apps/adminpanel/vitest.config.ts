import { fileURLToPath, URL } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  define: { __MJOLNIR_RELEASE__: JSON.stringify('test') },
  test: {
    name: 'adminpanel',
    include: ['test/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    setupFiles: ['test/setup.ts'],
    // Unit tests never read the generated `.env` (spec §5.5); the one required key is fixed here.
    env: { VITE_API_URL: 'http://localhost/api' },
  },
});
