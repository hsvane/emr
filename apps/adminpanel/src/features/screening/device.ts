/**
 * Per-device choices of the Screening section. Volunteers often share one user, so the station
 * belongs to the machine (this browser's localStorage), never to the user or the server.
 */
import { useCallback, useSyncExternalStore } from 'react';

/** The Supervisor station: outside the circuit, never a round station code (those match `Code`). */
export const SUPERVISOR = '@supervisor';
/** The Circuit station: read-only guide that shows where a patient goes next (always offered). */
export const CIRCUIT = '@circuit';

const ROUND_KEY = 'emr.screening.round';
const stationKey = (roundId: string) => `emr.screening.station.${roundId}`;

const listeners = new Set<() => void>();

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Private mode or storage disabled: the choice lasts only for this page.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

function useStored(key: string | null): [string | null, (value: string | null) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => (key ? read(key) : null),
    () => null,
  );
  const set = useCallback((next: string | null) => key && write(key, next), [key]);
  return [value, set];
}

/** The round last chosen on this device. */
export function useDeviceRound() {
  return useStored(ROUND_KEY);
}

/** The station this device works at in a round (or `SUPERVISOR`), null until chosen. */
export function useDeviceStation(roundId: string | null) {
  return useStored(roundId ? stationKey(roundId) : null);
}
