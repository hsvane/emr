/**
 * Feeds `perf.thresholds()` from the `perf.*` platform settings (spec §11.4, §17.5): the
 * process reads them from the system database at boot, refreshes every 60 s and immediately
 * on `platform:settings`. Works in both the API and the worker; the `platform:settings` event
 * reaches other processes through the EventBus from Stage 5.
 */
import type { Logger } from 'pino';

import type { Db } from '@mjolnir/db';
import { PERF_DEFAULTS, type PerfThresholdKey } from '@mjolnir/schemas';

import { appEvents } from './events.js';
import { perf } from './perf.js';
import { readAllSettings } from './settings.js';

export const PERF_REFRESH_MS = 60_000;

export async function refreshPerfThresholds(db: Db): Promise<void> {
  const stored = await readAllSettings(db, null);
  const next: Partial<Record<PerfThresholdKey, number>> = {};
  for (const name of Object.keys(PERF_DEFAULTS) as PerfThresholdKey[]) {
    const value = stored.get(`perf.${name}`)?.value;
    next[name] = typeof value === 'number' ? value : PERF_DEFAULTS[name];
  }
  perf.setThresholds(next);
}

/** Starts the refresh loop; returns a function that stops it. */
export function startPerfRefresh({ db, log }: { db: Db; log: Logger }): () => void {
  const refresh = () => {
    refreshPerfThresholds(db).catch((error: unknown) => {
      log.warn({ err: error }, 'perf thresholds refresh failed');
    });
  };
  refresh();
  const timer = setInterval(refresh, PERF_REFRESH_MS);
  timer.unref();
  const off = appEvents.on('platform:settings', ({ key }) => {
    if (key.startsWith('perf.')) refresh();
  });
  return () => {
    clearInterval(timer);
    off();
  };
}
