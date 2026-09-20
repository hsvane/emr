/**
 * Performance stream helper (spec §17.5). `perf.record` writes a `warn` line to the
 * `performance.jsonl` logger only when the measured value exceeds the threshold of the event;
 * every line carries `event`, `durationMs` and `thresholdMs` (or `tokens`/`thresholdTokens`).
 */
import type { Logger } from 'pino';

export const PERF_DEFAULTS = {
  slow_query_ms: 500,
  slow_request_ms: 2000,
  slow_job_ms: 60_000,
  slow_page_ms: 3000,
  slow_outbound_ms: 5000,
  ai_slow_ms: 20_000,
  ai_max_tokens: 8000,
} as const;

export type PerfThresholds = { -readonly [K in keyof typeof PERF_DEFAULTS]: number };

export type PerfEvent =
  | 'db.slow_query'
  | 'http.slow_request'
  | 'job.slow'
  | 'task.slow'
  | 'panel.slow_page'
  | 'outbound.slow'
  | 'ai.slow'
  | 'ai.high_tokens';

const EVENT_THRESHOLD: Record<PerfEvent, keyof PerfThresholds> = {
  'db.slow_query': 'slow_query_ms',
  'http.slow_request': 'slow_request_ms',
  'job.slow': 'slow_job_ms',
  'task.slow': 'slow_job_ms',
  'panel.slow_page': 'slow_page_ms',
  'outbound.slow': 'slow_outbound_ms',
  'ai.slow': 'ai_slow_ms',
  'ai.high_tokens': 'ai_max_tokens',
};

export interface RecordOptions {
  /** Writes to this logger instead of the configured one (e.g. `loggers.perfPanel` for client reports). */
  logger?: Logger | undefined;
}

export interface PerfFields {
  /** Measured duration; required for every event except `ai.high_tokens`. */
  durationMs?: number;
  /** Measured token count; only for `ai.high_tokens`. */
  tokens?: number;
  [key: string]: unknown;
}

let logger: Logger | undefined;
let thresholds: PerfThresholds = { ...PERF_DEFAULTS };

export const perf = {
  /** Binds the performance logger; `undefined` (or never calling this) disables recording. */
  configure(options: { logger: Logger | undefined; thresholds?: Partial<PerfThresholds> }): void {
    logger = options.logger;
    thresholds = { ...PERF_DEFAULTS, ...options.thresholds };
  },

  /** Current thresholds (defaults until the settings registry of Stage 5 overrides them). */
  thresholds(): Readonly<PerfThresholds> {
    return thresholds;
  },

  setThresholds(partial: Partial<PerfThresholds>): void {
    thresholds = { ...thresholds, ...partial };
  },

  /** Emits the event when its measure exceeds the threshold. Returns whether a line was written. */
  record(event: PerfEvent, fields: PerfFields, options: RecordOptions = {}): boolean {
    const target = options.logger ?? logger;
    if (!target) return false;
    const threshold = thresholds[EVENT_THRESHOLD[event]];
    if (event === 'ai.high_tokens') {
      const { tokens, ...rest } = fields;
      if (tokens === undefined || tokens <= threshold) return false;
      target.warn({ ...rest, event, tokens, thresholdTokens: threshold }, event);
      return true;
    }
    const { durationMs, ...rest } = fields;
    if (durationMs === undefined || durationMs <= threshold) return false;
    target.warn(
      { ...rest, event, durationMs: Math.round(durationMs), thresholdMs: threshold },
      event,
    );
    return true;
  },

  /** Times `fn` and records `event` when it exceeds the threshold, whether it resolves or throws. */
  async time<T>(
    event: PerfEvent,
    fn: () => Promise<T>,
    fields: Omit<PerfFields, 'durationMs'> = {},
  ): Promise<T> {
    const started = performance.now();
    try {
      return await fn();
    } finally {
      perf.record(event, { ...fields, durationMs: performance.now() - started });
    }
  },
};
