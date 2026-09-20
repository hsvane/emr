/**
 * Start times of route navigations, keyed by `location.key`, fed by the router subscription in
 * `main.tsx` and read by `usePagePerf` after the route committed (spec §16.4). Lives outside React
 * so the mark is taken when the router changes state, before the new route renders.
 */
export interface NavigationClock {
  mark: (key: string) => void;
  startedAt: (key: string) => number | undefined;
}

export function createNavigationClock(
  now: () => number = () => performance.now(),
): NavigationClock {
  const marks = new Map<string, number>();
  return {
    mark(key) {
      if (marks.has(key)) return;
      marks.set(key, now());
      // Keep the map small: only the last few navigations can still be measured.
      while (marks.size > 8) {
        const oldest = marks.keys().next().value;
        if (oldest === undefined) break;
        marks.delete(oldest);
      }
    },
    startedAt(key) {
      return marks.get(key);
    },
  };
}

export const navigationClock: NavigationClock = createNavigationClock();
