/**
 * `pnpm openapi:emit` (spec §10.6): builds the server without listening and writes the OpenAPI
 * document to `packages/api-client/openapi.json`, from which the typed client is generated.
 * Uses `mjolnir.config` (or the example) directly: no `.env`, no secrets, no log files.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { loadConfig } from '@mjolnir/config';

import { REPO_ROOT, buildApiConfig } from './config.js';
import { createLoggers } from './logging/logger.js';
import { bootLogger } from './process.js';
import { RELEASE } from './release.js';
import { buildServer } from './server.js';

const OUTPUT = resolve(REPO_ROOT, 'packages/api-client/openapi.json');

async function emit(): Promise<void> {
  const { config } = loadConfig();
  // Development-only routes are not part of the public contract; the platform scope is, so the
  // document is always emitted in multi-tenant mode whatever the local configuration says. The
  // AI routes are always mounted (their switch is a live platform setting, spec §5.3).
  const apiConfig = buildApiConfig({
    ...config,
    APP_ENV: 'production',
    TENANCY_MODE: 'multi',
  });
  const loggers = await createLoggers({
    service: 'script',
    env: 'production',
    release: RELEASE,
    level: 'fatal',
    logDir: apiConfig.logDir,
    pretty: false,
    rotate: { maxSizeMb: 1, maxFiles: 1 },
    perfEnabled: false,
    stdout: null,
    files: false,
  });
  const app = await buildServer({ apiConfig, loggers });
  await app.ready();
  const document = app.swagger();
  await app.close();
  await loggers.close();

  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  bootLogger.info(
    { file: OUTPUT, paths: Object.keys(document.paths ?? {}).length },
    'openapi written',
  );
}

emit().catch((err: unknown) => {
  bootLogger.fatal({ err }, 'openapi emit failed');
  process.exit(1);
});
