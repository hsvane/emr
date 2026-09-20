/**
 * Locale-aware formatting helpers (spec §15.2): the active i18n language drives every formatter
 * and dates are rendered in the user's timezone (profile) or the browser's when none is set.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';

let timezone: string | undefined;
const listeners = new Set<() => void>();

/** A timezone the runtime does not know (typo, old profile) must not break every date. */
export function isTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Set by the session when the profile loads; `undefined` restores the browser timezone. */
export function setTimezone(value: string | null | undefined): void {
  const next = value && isTimezone(value) ? value : undefined;
  if (next === timezone) return;
  timezone = next;
  for (const listener of listeners) listener();
}

export function useTimezone(): string | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => timezone,
    () => undefined,
  );
}

export function useFormatters() {
  const { i18n } = useTranslation();
  const timeZone = useTimezone();
  return useMemo(() => {
    const zone = timeZone ? { timeZone } : {};
    const dateTime = new Intl.DateTimeFormat(i18n.language, {
      dateStyle: 'medium',
      timeStyle: 'short',
      ...zone,
    });
    const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', ...zone });
    const relative = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto' });
    const number = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 });
    return {
      number: (value: number) => number.format(value),
      /** `1.5 MB` style size; binary steps are not used, storage quotas are quoted in decimal. */
      bytes: (value: number) => {
        const units = ['B', 'kB', 'MB', 'GB', 'TB'];
        let index = 0;
        let size = value;
        while (size >= 1000 && index < units.length - 1) {
          size /= 1000;
          index += 1;
        }
        return `${number.format(size)} ${units[index]}`;
      },
      dateTime: (value: string | Date | null | undefined) =>
        value ? dateTime.format(new Date(value)) : '',
      date: (value: string | Date | null | undefined) =>
        value ? date.format(new Date(value)) : '',
      /** "3 minutes ago" style text for timestamps up to a few days old, else the date. */
      ago: (value: string | Date | null | undefined) => {
        if (!value) return '';
        const diff = (new Date(value).getTime() - Date.now()) / 1000;
        const abs = Math.abs(diff);
        if (abs < 60) return relative.format(Math.round(diff), 'second');
        if (abs < 3600) return relative.format(Math.round(diff / 60), 'minute');
        if (abs < 86400) return relative.format(Math.round(diff / 3600), 'hour');
        if (abs < 86400 * 7) return relative.format(Math.round(diff / 86400), 'day');
        return dateTime.format(new Date(value));
      },
    };
  }, [i18n.language, timeZone]);
}
