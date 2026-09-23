/**
 * Test helpers: an in-memory server built from the example configuration, with every log line
 * captured in memory instead of files or stdout.
 */
import { Writable } from 'node:stream';

import { loadConfig, type MjolnirConfig } from '@mjolnir/config';

import { buildApiConfig } from '../src/config.js';
import { perf } from '../src/lib/perf.js';
import { createLoggers, type Loggers } from '../src/logging/logger.js';
import { buildServer, type App } from '../src/server.js';

export interface LogCapture extends Writable {
  lines: Record<string, unknown>[];
  /** The same lines as written, for assertions `JSON.parse` would hide (duplicate keys). */
  raw: string[];
}

/** A writable that parses every JSON line written to it. */
export function captureStream(): LogCapture {
  const lines: Record<string, unknown>[] = [];
  const raw: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      for (const line of chunk.toString().split('\n')) {
        if (!line.trim()) continue;
        raw.push(line);
        lines.push(JSON.parse(line) as Record<string, unknown>);
      }
      callback();
    },
  }) as LogCapture;
  stream.lines = lines;
  stream.raw = raw;
  return stream;
}

/** Keys that appear more than once in a flat JSON line (pino never dedupes bindings). */
export function duplicateKeys(line: string): string[] {
  const seen = new Map<string, number>();
  for (const match of line.matchAll(/"([^"]+)":/g)) {
    const key = match[1] as string;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return [...seen].filter(([, count]) => count > 1).map(([key]) => key);
}

export function exampleConfig(overrides: Partial<MjolnirConfig> = {}): MjolnirConfig {
  const { config } = loadConfig();
  return { ...config, ...overrides };
}

export interface TestServer {
  app: App;
  loggers: Loggers;
  logs: LogCapture;
  config: MjolnirConfig;
  close(): Promise<void>;
}

export async function testServer(overrides: Partial<MjolnirConfig> = {}): Promise<TestServer> {
  // No REDIS_URL from the developer's mjolnir.config: see `startTestApp`.
  const config = exampleConfig({
    APP_ENV: 'test',
    LOG_LEVEL: 'debug',
    REDIS_URL: '',
    ...overrides,
  });
  const logs = captureStream();
  const loggers = await createLoggers({
    service: 'api',
    env: config.APP_ENV,
    release: 'test',
    level: config.LOG_LEVEL,
    logDir: '',
    pretty: false,
    rotate: { maxSizeMb: 1, maxFiles: 1 },
    perfEnabled: config.LOG_PERF_ENABLED,
    stdout: logs,
    files: false,
  });
  perf.configure({ logger: loggers.perf });
  const apiConfig = buildApiConfig(config, { configHash: 'test-hash' });
  const app = await buildServer({ apiConfig, loggers, loadShedding: false });
  await app.ready();
  return {
    app,
    loggers,
    logs,
    config,
    async close() {
      await app.close();
      await loggers.close();
    },
  };
}
