/**
 * Locale-aware formatting helpers (spec §15.2, §16.5): the active i18n language drives every
 * formatter, dates are rendered in the user's timezone (profile) or the browser's when none is
 * set, and the tenant's `general.date_format` / `general.time_format` fix their shape. Every date
 * the panel prints goes through `useFormatters()`; nothing calls `toLocale*String` directly.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';

import type { DateFormat, TimeFormat } from '@mjolnir/schemas';

export interface DisplayFormats {
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
}

const DEFAULT_DISPLAY: DisplayFormats = { dateFormat: 'locale', timeFormat: 'locale' };

let timezone: string | undefined;
let display: DisplayFormats = DEFAULT_DISPLAY;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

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
  notify();
}

export function useTimezone(): string | undefined {
  return useSyncExternalStore(
    subscribe,
    () => timezone,
    () => undefined,
  );
}

/** Set by the session from `/auth/me`; `undefined` restores the language defaults. */
export function setDisplayFormats(value: DisplayFormats | undefined): void {
  const next = value ?? DEFAULT_DISPLAY;
  if (next.dateFormat === display.dateFormat && next.timeFormat === display.timeFormat) return;
  display = { dateFormat: next.dateFormat, timeFormat: next.timeFormat };
  notify();
}

export function useDisplayFormats(): DisplayFormats {
  return useSyncExternalStore(
    subscribe,
    () => display,
    () => DEFAULT_DISPLAY,
  );
}

/** Today in the browser's calendar as `YYYY-MM-DD`, e.g. the `min` of a future-only field. */
export function todayIso(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

type Printer = (date: Date) => string;

/** Date printer for `format`: the language's medium style, or a fixed day/month/year order. */
function datePrinter(language: string, format: DateFormat, zone: { timeZone?: string }): Printer {
  if (format === 'locale') {
    const intl = new Intl.DateTimeFormat(language, { dateStyle: 'medium', ...zone });
    return (date) => intl.format(date);
  }
  const intl = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...zone,
  });
  return (date) => {
    const parts = Object.fromEntries(intl.formatToParts(date).map((p) => [p.type, p.value]));
    return format
      .replace('yyyy', parts.year ?? '')
      .replace('MM', parts.month ?? '')
      .replace('dd', parts.day ?? '');
  };
}

function timePrinter(language: string, format: TimeFormat, zone: { timeZone?: string }): Printer {
  const cycle = format === '24h' ? { hourCycle: 'h23' as const } : {};
  const twelve = format === '12h' ? { hour12: true } : {};
  const intl = new Intl.DateTimeFormat(language, {
    timeStyle: 'short',
    ...cycle,
    ...twelve,
    ...zone,
  });
  return (date) => intl.format(date);
}

/**
 * Printers for calendar values without a timezone (a birth date, the day typed into a filter):
 * `2026-03-07` or `2026-03-07T18:30` is shown as written, never shifted into the user's zone.
 */
export function wallPrinters(language: string, formats: DisplayFormats) {
  const utc = { timeZone: 'UTC' };
  const date = datePrinter(language, formats.dateFormat, utc);
  const time = timePrinter(language, formats.timeFormat, utc);
  const toUtc = (value: string) => {
    const [y, m, d] = value.slice(0, 10).split('-').map(Number);
    const [hh, mm] = value.length > 10 ? value.slice(11, 16).split(':').map(Number) : [0, 0];
    return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, hh ?? 0, mm ?? 0));
  };
  return {
    date: (value: string) => (value ? date(toUtc(value)) : ''),
    dateTime: (value: string) => (value ? `${date(toUtc(value))} ${time(toUtc(value))}` : ''),
    time: (value: string) => (value ? time(toUtc(value)) : ''),
  };
}

export function useFormatters() {
  const { i18n } = useTranslation();
  const timeZone = useTimezone();
  const formats = useDisplayFormats();
  return useMemo(() => {
    const zone = timeZone ? { timeZone } : {};
    const printDate = datePrinter(i18n.language, formats.dateFormat, zone);
    const printTime = timePrinter(i18n.language, formats.timeFormat, zone);
    const dateTime = { format: (date: Date) => `${printDate(date)} ${printTime(date)}` };
    const date = { format: printDate };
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
      time: (value: string | Date | null | undefined) => (value ? printTime(new Date(value)) : ''),
      /** Calendar values without a timezone; see `wallPrinters`. */
      wall: wallPrinters(i18n.language, formats),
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
  }, [i18n.language, timeZone, formats]);
}
