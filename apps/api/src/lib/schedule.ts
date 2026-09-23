/**
 * Cron schedule helpers (spec §12.6): validation of expressions and time zones, next-run
 * computation in a zone and the minimum-interval guardrail applied to tenant overrides and
 * scheduled tasks. Five-field expressions and the `@hourly|@daily|@weekly|@monthly` aliases
 * are accepted; seconds and `@minutely`/`@secondly` are not.
 */
import { CronExpressionParser } from 'cron-parser';

export type ScheduleError =
  'invalid_cron_expression' | 'invalid_timezone' | 'cron_interval_too_short';

export class ScheduleValidationError extends Error {
  constructor(readonly code: ScheduleError) {
    super(code);
    this.name = 'ScheduleValidationError';
  }
}

const ALIASES = new Set(['@hourly', '@daily', '@weekly', '@monthly', '@yearly', '@annually']);

export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

function parse(schedule: string, timezone: string, from: Date) {
  const expression = schedule.trim();
  if (!ALIASES.has(expression) && expression.split(/\s+/).length !== 5) {
    throw new ScheduleValidationError('invalid_cron_expression');
  }
  try {
    return CronExpressionParser.parse(expression, {
      currentDate: from,
      tz: timezone,
      strict: false,
    });
  } catch {
    throw new ScheduleValidationError('invalid_cron_expression');
  }
}

/** Throws `ScheduleValidationError` when the expression or the zone is not usable. */
export function assertSchedule(schedule: string, timezone: string): void {
  if (!isValidTimezone(timezone)) throw new ScheduleValidationError('invalid_timezone');
  parse(schedule, timezone, new Date());
}

/** Next `count` occurrences strictly after `from`. */
export function nextRuns(schedule: string, timezone: string, from: Date, count = 1): Date[] {
  const it = parse(schedule, timezone, from);
  const out: Date[] = [];
  while (out.length < count && it.hasNext()) out.push(it.next().toDate());
  return out;
}

export function nextRun(schedule: string, timezone: string, from: Date): Date | null {
  return nextRuns(schedule, timezone, from, 1)[0] ?? null;
}

/**
 * Smallest gap between consecutive occurrences over a sample window, in minutes. Compared with
 * `jobs.tenant_min_interval_minutes` (and a cron's `minIntervalMinutes`) before accepting a
 * tenant schedule; `Infinity` for schedules that never repeat inside the window.
 */
export function minIntervalMinutes(schedule: string, timezone: string, from = new Date()): number {
  const dates = nextRuns(schedule, timezone, from, 60);
  let min = Number.POSITIVE_INFINITY;
  for (let i = 1; i < dates.length; i += 1) {
    const current = dates[i];
    const previous = dates[i - 1];
    if (!current || !previous) continue;
    const gap = (current.getTime() - previous.getTime()) / 60_000;
    if (gap < min) min = gap;
  }
  return min;
}

/** `assertSchedule` plus the interval guardrail; the caller passes the stricter of the two limits. */
export function assertTenantSchedule(schedule: string, timezone: string, minMinutes: number): void {
  assertSchedule(schedule, timezone);
  if (minIntervalMinutes(schedule, timezone) < minMinutes) {
    throw new ScheduleValidationError('cron_interval_too_short');
  }
}

/** Occurrences missed between `since` and `now`; the scheduler runs at most one of them (catch-up once). */
export function missedRuns(
  schedule: string,
  timezone: string,
  since: Date,
  now: Date,
  limit = 100,
): Date[] {
  const it = parse(schedule, timezone, since);
  const out: Date[] = [];
  while (out.length < limit && it.hasNext()) {
    const next = it.next().toDate();
    if (next.getTime() > now.getTime()) break;
    out.push(next);
  }
  return out;
}
