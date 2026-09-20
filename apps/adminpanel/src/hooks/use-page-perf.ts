/**
 * `usePagePerf` (spec §16.4, §17.5): measures the three phases of every route and hands them to
 * the `PagePerfRecorder`, which posts the slow ones.
 *
 * - `navigation`: the document's Navigation Timing entry, once per page load.
 * - `render`: from the router's state change (marked in the `NavigationClock`) to the first
 *   painted frame of the new route.
 * - `data`: from the same mark to the moment the TanStack Query fetches started by the route
 *   settle for the first time.
 */
import { useIsFetching } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useLocation, useMatches } from 'react-router';

import type { NavigationClock } from '@/lib/navigation-clock';
import type { PagePerfRecorder } from '@/lib/page-perf';

export interface UsePagePerfOptions {
  recorder: PagePerfRecorder;
  clock: NavigationClock;
  /** `perf.slowPageMs` from `/public/config`; `undefined` until it is known, `0` disables. */
  thresholdMs: number | undefined;
}

interface RouteHandle {
  page?: string;
}

/** Route pattern of the deepest match that declares one (`handle.page`), else the pathname. */
export function pageOf(matches: readonly { handle: unknown }[], pathname: string): string {
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const handle = matches[index]?.handle as RouteHandle | undefined;
    if (typeof handle?.page === 'string') return handle.page;
  }
  return pathname;
}

function navigationDuration(entry: PerformanceEntry): number {
  const timing = entry as PerformanceNavigationTiming;
  if (timing.duration > 0) return timing.duration;
  return timing.domContentLoadedEventEnd > 0 ? timing.domContentLoadedEventEnd : 0;
}

export function usePagePerf({ recorder, clock, thresholdMs }: UsePagePerfOptions): void {
  const location = useLocation();
  const matches = useMatches();
  const fetching = useIsFetching();
  const page = pageOf(matches, location.pathname);
  const locationKey = location.key;

  const navigationReported = useRef(false);
  const dataPhase = useRef({ key: '', sawFetch: false, done: true });

  useEffect(() => {
    recorder.setThreshold(thresholdMs);
  }, [recorder, thresholdMs]);

  useEffect(() => {
    if (navigationReported.current || typeof PerformanceObserver === 'undefined') return;
    let observer: PerformanceObserver;
    try {
      observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const durationMs = navigationDuration(entry);
          if (durationMs <= 0 || navigationReported.current) continue;
          navigationReported.current = true;
          recorder.record({ page, phase: 'navigation', durationMs, url: window.location.href });
        }
        observer.disconnect();
      });
      observer.observe({ type: 'navigation', buffered: true });
    } catch {
      return;
    }
    return () => observer.disconnect();
  }, [recorder, page]);

  useEffect(() => {
    const startedAt = clock.startedAt(locationKey);
    if (startedAt === undefined) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        recorder.record({
          page,
          phase: 'render',
          durationMs: performance.now() - startedAt,
          url: window.location.href,
        });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [clock, recorder, locationKey, page]);

  useEffect(() => {
    if (dataPhase.current.key !== locationKey) {
      dataPhase.current = { key: locationKey, sawFetch: false, done: false };
    }
    const state = dataPhase.current;
    if (state.done) return;
    if (fetching > 0) {
      state.sawFetch = true;
      return;
    }
    if (!state.sawFetch) return;
    state.done = true;
    const startedAt = clock.startedAt(locationKey);
    if (startedAt === undefined) return;
    recorder.record({
      page,
      phase: 'data',
      durationMs: performance.now() - startedAt,
      url: window.location.href,
    });
  }, [clock, recorder, locationKey, page, fetching]);
}
