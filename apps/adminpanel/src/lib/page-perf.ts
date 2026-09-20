/**
 * Page performance reporting (spec §16.4, §17.5). The recorder receives measurements from
 * `usePagePerf` and posts the ones above `perf.slowPageMs` to `POST /v1/client-perf`. The
 * threshold arrives with `/public/config`, so measurements taken before it is known are held
 * and evaluated once it is; `0` discards everything.
 */
import type { ApiClient } from '@mjolnir/api-client';

export type PerfPhase = 'navigation' | 'render' | 'data';

export interface PerfMeasurement {
  /** Route pattern, e.g. `/users/:id`. */
  page: string;
  phase: PerfPhase;
  durationMs: number;
  url?: string;
}

export interface ClientPerfReport extends PerfMeasurement {
  thresholdMs: number;
  release: string;
}

export interface PagePerfRecorderOptions {
  release: string;
  send: (report: ClientPerfReport) => Promise<void>;
  /** Measurements held while the threshold is unknown. */
  maxPending?: number;
}

export class PagePerfRecorder {
  private thresholdMs: number | undefined;
  private pending: PerfMeasurement[] = [];
  private readonly maxPending: number;

  constructor(private readonly options: PagePerfRecorderOptions) {
    this.maxPending = options.maxPending ?? 50;
  }

  /** `undefined` means "not known yet"; `0` disables reporting. */
  setThreshold(thresholdMs: number | undefined): void {
    this.thresholdMs = thresholdMs;
    if (thresholdMs === undefined) return;
    const held = this.pending;
    this.pending = [];
    for (const measurement of held) this.evaluate(measurement);
  }

  record(measurement: PerfMeasurement): void {
    if (this.thresholdMs === undefined) {
      this.pending.push(measurement);
      if (this.pending.length > this.maxPending) this.pending.shift();
      return;
    }
    this.evaluate(measurement);
  }

  private evaluate(measurement: PerfMeasurement): void {
    const thresholdMs = this.thresholdMs;
    if (!thresholdMs || thresholdMs <= 0) return;
    if (measurement.durationMs <= thresholdMs) return;
    const report: ClientPerfReport = {
      ...measurement,
      durationMs: Math.round(measurement.durationMs),
      thresholdMs,
      release: this.options.release,
    };
    void this.options.send(report).catch(() => undefined);
  }
}

/** `send` implementation over the typed client. */
export function sendClientPerf(api: ApiClient): PagePerfRecorderOptions['send'] {
  return async (report) => {
    await api.POST('/v1/client-perf', { body: report, keepalive: true });
  };
}
