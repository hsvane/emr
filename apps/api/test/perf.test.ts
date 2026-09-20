import pino from 'pino';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { captureStream, type LogCapture } from './helpers.js';
import { PERF_DEFAULTS, perf } from '../src/lib/perf.js';

describe('perf', () => {
  let out: LogCapture;

  beforeEach(() => {
    out = captureStream();
    perf.configure({
      logger: pino({ level: 'warn', formatters: { level: (label) => ({ level: label }) } }, out),
    });
  });

  afterEach(() => {
    perf.configure({ logger: undefined });
  });

  it('exposes the §17.5 defaults', () => {
    expect(perf.thresholds()).toEqual(PERF_DEFAULTS);
    expect(PERF_DEFAULTS.slow_request_ms).toBe(2000);
  });

  it('records only when the threshold is exceeded', () => {
    expect(perf.record('db.slow_query', { durationMs: 10, sql: 'select 1' })).toBe(false);
    expect(perf.record('db.slow_query', { durationMs: 900.6, sql: 'select 1' })).toBe(true);
    expect(out.lines).toHaveLength(1);
    expect(out.lines[0]).toMatchObject({
      level: 'warn',
      event: 'db.slow_query',
      durationMs: 901,
      thresholdMs: 500,
      sql: 'select 1',
      msg: 'db.slow_query',
    });
  });

  it('uses token thresholds for ai.high_tokens', () => {
    expect(perf.record('ai.high_tokens', { tokens: 100 })).toBe(false);
    expect(perf.record('ai.high_tokens', { tokens: 9000, model: 'x' })).toBe(true);
    expect(out.lines[0]).toMatchObject({
      event: 'ai.high_tokens',
      tokens: 9000,
      thresholdTokens: 8000,
    });
  });

  it('honours overridden thresholds and times functions', async () => {
    perf.setThresholds({ slow_job_ms: 1 });
    await perf.time('job.slow', () => new Promise((done) => setTimeout(done, 5)), { job: 'x' });
    expect(out.lines[0]).toMatchObject({ event: 'job.slow', job: 'x', thresholdMs: 1 });
    await expect(
      perf.time('job.slow', async () => {
        throw new Error('fail');
      }),
    ).rejects.toThrow('fail');
  });

  it('is silent without a logger', () => {
    perf.configure({ logger: undefined });
    expect(perf.record('http.slow_request', { durationMs: 99_999 })).toBe(false);
  });
});
