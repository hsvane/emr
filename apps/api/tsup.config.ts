import { defineConfig } from 'tsup';

/**
 * Bundles the two entry points. Workspace packages export TypeScript sources, so they are inlined;
 * everything from node_modules — including what the workspace packages import, such as the native
 * `@node-rs/argon2` — stays external and is installed next to `dist/` in production.
 */
export default defineConfig({
  entry: { main: 'src/main.ts', worker: 'src/worker.ts' },
  format: ['esm'],
  platform: 'node',
  target: 'node24',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: false,
  noExternal: [/^@mjolnir\//],
  // Any other bare specifier (a package or a `node:` builtin) is resolved at runtime.
  external: [/^[^./]/],
});
