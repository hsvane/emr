/**
 * Logger factory (spec §17.1–§17.2).
 *
 * All streams run in-process through `pino.multistream` rather than worker-thread transports so
 * that `flushSync()`/`close()` are deterministic (needed by the fatal handlers and the tests).
 *
 * Files are written by pino-roll as `<name>.<n>.jsonl` inside `logDir`.
 */
import { resolve } from 'node:path';
import type { Writable } from 'node:stream';

import pino, { type DestinationStream, type Level, type Logger } from 'pino';
import pretty from 'pino-pretty';
import buildRoll, { type PinoRollStream } from 'pino-roll';

import { CENSOR, REDACT_PATHS, maskSecrets } from './redact.js';

export type ServiceName = 'api' | 'worker' | 'panel' | 'script';

export interface LoggerOptions {
  service: ServiceName;
  env: string;
  release: string;
  level: Level;
  /** Absolute log directory. */
  logDir: string;
  /** Pretty stdout (development) instead of JSON. */
  pretty: boolean;
  rotate: { maxSizeMb: number; maxFiles: number };
  /** `LOG_PERF_ENABLED`; when false no `performance` logger is created. */
  perfEnabled: boolean;
  /**
   * Replacement for stdout (tests). `null` disables the stdout stream; `undefined` uses
   * `process.stdout`.
   */
  stdout?: Writable | null;
  /** Skip the file streams entirely (tests, OpenAPI emit). Defaults to true. */
  files?: boolean;
}

export interface Loggers {
  /** The service logger (`<service>.jsonl` + `error.jsonl` + stdout). */
  logger: Logger;
  /** Performance stream (`performance.jsonl`, plus stdout in development); `undefined` when disabled. */
  perf: Logger | undefined;
  /** The performance stream for client reports (§17.5), tagged `service: panel`; `undefined` when disabled. */
  perfPanel: Logger | undefined;
  /** Client-side reports (`panel.jsonl` + `error.jsonl`), always tagged `service: panel`. */
  panel: Logger;
  /** Flushes every stream synchronously (fatal path). */
  flushSync(): void;
  /** Flushes and closes every stream. */
  close(): Promise<void>;
}

const BASE_OPTIONS = {
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: {
    level: (label: string) => ({ level: label }),
    log: (obj: Record<string, unknown>) => maskSecrets(obj),
  },
  serializers: { err: pino.stdSerializers.err },
  redact: { paths: REDACT_PATHS, censor: CENSOR },
} satisfies pino.LoggerOptions;

function rollStream(
  logDir: string,
  name: string,
  rotate: LoggerOptions['rotate'],
): Promise<PinoRollStream> {
  return buildRoll({
    // pino-roll 4.0.0 ignores the `extension` option and derives it from the file name instead.
    file: resolve(logDir, `${name}.jsonl`),
    size: `${rotate.maxSizeMb}m`,
    limit: { count: rotate.maxFiles },
    mkdir: true,
  });
}

function stdoutStream(options: LoggerOptions): DestinationStream | null {
  if (options.stdout === null) return null;
  if (options.stdout) return options.stdout;
  if (options.pretty) {
    return pretty({
      colorize: true,
      translateTime: 'SYS:HH:MM:ss.l',
      ignore: 'service,env,release',
      destination: 1,
    });
  }
  return pino.destination({ fd: 1, sync: false });
}

interface Closable {
  flushSync?: () => void;
  flush?: (cb?: (err?: Error | null) => void) => void;
  end?: () => void;
}

function flushOne(stream: Closable): void {
  try {
    stream.flushSync?.();
  } catch {
    // stdout may already be closed; nothing else can be done on the fatal path
  }
}

function closeOne(stream: Closable): Promise<void> {
  return new Promise<void>((done) => {
    if (typeof stream.flush === 'function') {
      stream.flush(() => done());
    } else {
      done();
    }
  }).then(() => {
    stream.end?.();
  });
}

export async function createLoggers(options: LoggerOptions): Promise<Loggers> {
  const useFiles = options.files ?? true;
  const owned: Closable[] = [];
  const stdout = stdoutStream(options);
  if (stdout) owned.push(stdout as Closable);

  const roll = (name: string): Promise<PinoRollStream | null> =>
    useFiles ? rollStream(options.logDir, name, options.rotate) : Promise.resolve(null);
  const serviceRoll = await roll(options.service);
  const errorRoll = await roll('error');
  const panelRoll = await roll('panel');
  const perfRoll = options.perfEnabled ? await roll('performance') : null;
  for (const stream of [serviceRoll, errorRoll, panelRoll, perfRoll]) {
    if (stream) owned.push(stream);
  }

  const base = { service: options.service, env: options.env, release: options.release };
  // Panel and performance lines also reach stdout in development (and any injected stream).
  const mirror = options.env === 'development' || Boolean(options.stdout);

  const serviceStreams: pino.StreamEntry[] = [];
  if (serviceRoll) serviceStreams.push({ level: options.level, stream: serviceRoll });
  if (errorRoll) serviceStreams.push({ level: 'error', stream: errorRoll });
  if (stdout) serviceStreams.push({ level: options.level, stream: stdout });
  const logger = pino(
    { ...BASE_OPTIONS, level: options.level, base },
    pino.multistream(serviceStreams, { dedupe: false }),
  );

  const panelStreams: pino.StreamEntry[] = [];
  if (panelRoll) panelStreams.push({ level: 'info', stream: panelRoll });
  if (errorRoll) panelStreams.push({ level: 'error', stream: errorRoll });
  if (stdout && mirror) panelStreams.push({ level: 'info', stream: stdout });
  const panel = pino(
    { ...BASE_OPTIONS, level: 'info', base: { ...base, service: 'panel' } },
    pino.multistream(panelStreams, { dedupe: false }),
  );

  let perf: Logger | undefined;
  let perfPanel: Logger | undefined;
  if (options.perfEnabled) {
    const perfStreams: pino.StreamEntry[] = [];
    if (perfRoll) perfStreams.push({ level: 'warn', stream: perfRoll });
    if (stdout && mirror) perfStreams.push({ level: 'warn', stream: stdout });
    const perfStream = pino.multistream(perfStreams, { dedupe: false });
    perf = pino({ ...BASE_OPTIONS, level: 'warn', base }, perfStream);
    // pino never dedupes bindings, so the panel origin gets its own instance instead of a per-line
    // `service` override (which would print the key twice).
    perfPanel = pino(
      { ...BASE_OPTIONS, level: 'warn', base: { ...base, service: 'panel' } },
      perfStream,
    );
  }

  return {
    logger,
    perf,
    perfPanel,
    panel,
    flushSync() {
      for (const stream of owned) flushOne(stream);
    },
    async close() {
      await Promise.all(owned.map((stream) => closeOne(stream)));
    },
  };
}
