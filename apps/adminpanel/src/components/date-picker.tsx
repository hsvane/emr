/**
 * The panel's only date control (spec §16.5). Native `<input type="date">` is not used: its look
 * and format follow the browser, not the tenant's `general.date_format`.
 *
 * - `mode="date"` edits `YYYY-MM-DD`, `mode="datetime"` edits `YYYY-MM-DDTHH:mm`; both are wall
 *   values (no timezone). Callers convert to an instant where the API needs one.
 * - `kind="birthdate"` (or any field whose year is far from today) opens on the year grid, caps the
 *   range at today and offers a year list plus 20-year jumps, so 1950 is two clicks away.
 */
import {
  CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  X,
} from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { todayIso, useFormatters } from '@/lib/format';
import { cn } from '@/lib/utils';

export interface DatePickerProps {
  /** `''` when empty; `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm` depending on `mode`. */
  value: string;
  onChange: (value: string) => void;
  mode?: 'date' | 'datetime';
  /** `birthdate`: starts on the year grid, latest day is today, earliest 120 years back. */
  kind?: 'default' | 'birthdate' | undefined;
  /** Inclusive bounds, `YYYY-MM-DD`. */
  min?: string | undefined;
  max?: string | undefined;
  /** Minute choices step; the current minute is always offered. */
  minuteStep?: number;
  clearable?: boolean;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
  'aria-label'?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string | undefined;
}

type View = 'days' | 'months' | 'years';

const YEARS_PER_PAGE = 20;
const BIRTHDATE_SPAN = 120;

const pad = (n: number, size = 2) => String(n).padStart(size, '0');
const isoDay = (y: number, m: number, d: number) => `${pad(y, 4)}-${pad(m + 1)}-${pad(d)}`;

function parse(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]) - 1,
    day: Number(match[3]),
    hour: match[4] ? Number(match[4]) : 0,
    minute: match[5] ? Number(match[5]) : 0,
  };
}

/** First weekday of the language (0 = Sunday), Monday when the runtime cannot tell. */
function firstWeekday(language: string): number {
  try {
    const locale = new Intl.Locale(language) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const info = locale.getWeekInfo?.() ?? locale.weekInfo;
    if (info) return info.firstDay % 7;
  } catch {
    // Unknown tag: fall through to Monday.
  }
  return language.toLowerCase() === 'en-us' || language === 'en' ? 0 : 1;
}

export function DatePicker({
  value,
  onChange,
  mode = 'date',
  kind = 'default',
  min,
  max,
  minuteStep = 5,
  clearable = true,
  placeholder,
  disabled,
  id,
  className,
  ...aria
}: DatePickerProps) {
  const { t, i18n } = useTranslation('common');
  const formatters = useFormatters();
  const birthdate = kind === 'birthdate';
  const today = todayIso();
  const [thisYear] = today.split('-').map(Number) as [number];
  const upper = max ?? (birthdate ? today : undefined);
  const lower = min ?? (birthdate ? `${pad(thisYear - BIRTHDATE_SPAN, 4)}-01-01` : undefined);

  const selected = parse(value);
  const fallback = parse(upper && upper < today ? upper : today) ?? parse(today);
  const anchor = selected ?? fallback ?? { year: thisYear, month: 0 };
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>('days');
  const [cursor, setCursor] = useState({ year: anchor.year, month: anchor.month });
  const [hour, setHour] = useState(selected?.hour ?? 0);
  const [minute, setMinute] = useState(selected?.minute ?? 0);

  const lowerYear = lower ? Number(lower.slice(0, 4)) : thisYear - 100;
  const upperYear = upper ? Number(upper.slice(0, 4)) : thisYear + 20;

  const names = useMemo(() => {
    const lang = i18n.language || 'en';
    const month = new Intl.DateTimeFormat(lang, { month: 'long', timeZone: 'UTC' });
    const monthShort = new Intl.DateTimeFormat(lang, { month: 'short', timeZone: 'UTC' });
    const weekday = new Intl.DateTimeFormat(lang, { weekday: 'narrow', timeZone: 'UTC' });
    const first = firstWeekday(lang);
    // 2023-01-01 was a Sunday.
    const weekdays = Array.from({ length: 7 }, (_, i) =>
      weekday.format(new Date(Date.UTC(2023, 0, 1 + ((first + i) % 7)))),
    );
    return {
      first,
      weekdays,
      month: (m: number) => month.format(new Date(Date.UTC(2023, m, 1))),
      monthShort: (m: number) => monthShort.format(new Date(Date.UTC(2023, m, 1))),
    };
  }, [i18n.language]);

  const outOfRange = (iso: string) =>
    (lower !== undefined && iso < lower) || (upper !== undefined && iso > upper);

  const emit = (day: string, h = hour, m = minute) => {
    onChange(mode === 'datetime' ? `${day}T${pad(h)}:${pad(m)}` : day);
  };

  const onOpenChange = (next: boolean) => {
    if (next) {
      const start = parse(value) ?? anchor;
      setCursor({ year: start.year, month: start.month });
      setHour(parse(value)?.hour ?? 0);
      setMinute(parse(value)?.minute ?? 0);
      setView(birthdate && !value ? 'years' : 'days');
    }
    setOpen(next);
  };

  const pickDay = (iso: string) => {
    emit(iso);
    if (mode === 'date') setOpen(false);
  };

  const shiftMonth = (delta: number) => {
    const index = cursor.year * 12 + cursor.month + delta;
    setCursor({ year: Math.floor(index / 12), month: ((index % 12) + 12) % 12 });
  };

  const pageStart =
    cursor.year -
    ((((cursor.year - lowerYear) % YEARS_PER_PAGE) + YEARS_PER_PAGE) % YEARS_PER_PAGE);

  const label = value
    ? mode === 'datetime'
      ? formatters.wall.dateTime(value)
      : formatters.wall.date(value)
    : (placeholder ??
      t(mode === 'datetime' ? 'date_picker.pick_datetime' : 'date_picker.pick_date'));

  const years = Array.from({ length: upperYear - lowerYear + 1 }, (_, i) => upperYear - i);
  const steps = Array.from({ length: Math.ceil(60 / minuteStep) }, (_, i) => i * minuteStep);
  const minutes = steps.includes(minute) ? steps : [...steps, minute].sort((a, b) => a - b);
  const hourLabel = (h: number) => formatters.wall.time(`2000-01-01T${pad(h)}:00`);

  return (
    <div className={cn('relative inline-flex w-full max-w-[16rem] items-center', className)}>
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            disabled={disabled}
            aria-label={aria['aria-label']}
            aria-invalid={aria['aria-invalid']}
            aria-describedby={aria['aria-describedby']}
            className={cn(
              'w-full justify-start font-normal',
              clearable && value ? 'pr-8' : null,
              !value && 'text-muted-foreground',
            )}
          >
            <CalendarIcon className="size-4 opacity-60" />
            <span className="truncate">{label}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto" onOpenAutoFocus={(event) => event.preventDefault()}>
          <div className="grid w-[17rem] gap-2" data-slot="date-picker">
            <div className="flex items-center gap-1">
              {view === 'days' ? (
                <>
                  <NavButton label={t('date_picker.previous_year')} onClick={() => shiftMonth(-12)}>
                    <ChevronsLeft />
                  </NavButton>
                  <NavButton label={t('date_picker.previous_month')} onClick={() => shiftMonth(-1)}>
                    <ChevronLeft />
                  </NavButton>
                </>
              ) : (
                <NavButton
                  label={t('date_picker.previous_years', { count: YEARS_PER_PAGE })}
                  onClick={() =>
                    setCursor((c) => ({
                      ...c,
                      year: c.year - (view === 'years' ? YEARS_PER_PAGE : 1),
                    }))
                  }
                >
                  <ChevronsLeft />
                </NavButton>
              )}
              <div className="flex flex-1 items-center justify-center gap-1 text-sm font-medium">
                <button
                  type="button"
                  className="rounded px-1 capitalize hover:bg-accent"
                  onClick={() => setView(view === 'months' ? 'days' : 'months')}
                  aria-label={t('date_picker.choose_month')}
                >
                  {names.month(cursor.month)}
                </button>
                <select
                  className="rounded bg-transparent px-1 hover:bg-accent"
                  value={cursor.year}
                  aria-label={t('date_picker.choose_year')}
                  onChange={(event) => {
                    setCursor((c) => ({ ...c, year: Number(event.target.value) }));
                    setView('days');
                  }}
                >
                  {years.includes(cursor.year) ? null : (
                    <option value={cursor.year}>{cursor.year}</option>
                  )}
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="rounded px-1 text-xs text-muted-foreground hover:bg-accent"
                  onClick={() => setView(view === 'years' ? 'days' : 'years')}
                >
                  {t('date_picker.years')}
                </button>
              </div>
              {view === 'days' ? (
                <>
                  <NavButton label={t('date_picker.next_month')} onClick={() => shiftMonth(1)}>
                    <ChevronRight />
                  </NavButton>
                  <NavButton label={t('date_picker.next_year')} onClick={() => shiftMonth(12)}>
                    <ChevronsRight />
                  </NavButton>
                </>
              ) : (
                <NavButton
                  label={t('date_picker.next_years', { count: YEARS_PER_PAGE })}
                  onClick={() =>
                    setCursor((c) => ({
                      ...c,
                      year: c.year + (view === 'years' ? YEARS_PER_PAGE : 1),
                    }))
                  }
                >
                  <ChevronsRight />
                </NavButton>
              )}
            </div>

            {view === 'years' ? (
              <div className="grid grid-cols-4 gap-1">
                {Array.from({ length: YEARS_PER_PAGE }, (_, i) => pageStart + i).map((y) => {
                  const blocked = y < lowerYear || y > upperYear;
                  return (
                    <CellButton
                      key={y}
                      active={selected?.year === y}
                      disabled={blocked}
                      onClick={() => {
                        setCursor((c) => ({ ...c, year: y }));
                        setView('months');
                      }}
                    >
                      {y}
                    </CellButton>
                  );
                })}
              </div>
            ) : null}

            {view === 'months' ? (
              <div className="grid grid-cols-3 gap-1">
                {Array.from({ length: 12 }, (_, m) => m).map((m) => {
                  const blocked =
                    outOfRange(
                      isoDay(
                        cursor.year,
                        m,
                        new Date(Date.UTC(cursor.year, m + 1, 0)).getUTCDate(),
                      ),
                    ) && outOfRange(isoDay(cursor.year, m, 1));
                  return (
                    <CellButton
                      key={m}
                      className="capitalize"
                      active={selected?.year === cursor.year && selected.month === m}
                      disabled={blocked}
                      onClick={() => {
                        setCursor((c) => ({ ...c, month: m }));
                        setView('days');
                      }}
                    >
                      {names.monthShort(m)}
                    </CellButton>
                  );
                })}
              </div>
            ) : null}

            {view === 'days' ? (
              <DayGrid
                year={cursor.year}
                month={cursor.month}
                first={names.first}
                weekdays={names.weekdays}
                today={today}
                selected={value.slice(0, 10)}
                outOfRange={outOfRange}
                onPick={pickDay}
              />
            ) : null}

            {mode === 'datetime' ? (
              <div className="flex items-center gap-2 border-t pt-2 text-sm">
                <span className="text-muted-foreground">{t('date_picker.time')}</span>
                <select
                  className="h-8 rounded-md border bg-transparent px-1"
                  aria-label={t('date_picker.hour')}
                  value={hour}
                  onChange={(event) => {
                    const h = Number(event.target.value);
                    setHour(h);
                    if (value) emit(value.slice(0, 10), h, minute);
                  }}
                >
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>
                      {hourLabel(h)}
                    </option>
                  ))}
                </select>
                <span>:</span>
                <select
                  className="h-8 rounded-md border bg-transparent px-1"
                  aria-label={t('date_picker.minute')}
                  value={minute}
                  onChange={(event) => {
                    const m = Number(event.target.value);
                    setMinute(m);
                    if (value) emit(value.slice(0, 10), hour, m);
                  }}
                >
                  {minutes.map((m) => (
                    <option key={m} value={m}>
                      {pad(m)}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="flex items-center justify-between border-t pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={outOfRange(today)}
                onClick={() => {
                  if (mode === 'datetime') {
                    const now = new Date();
                    setHour(now.getHours());
                    setMinute(now.getMinutes());
                    emit(today, now.getHours(), now.getMinutes());
                  } else {
                    pickDay(today);
                  }
                  const [y, m] = today.split('-').map(Number) as [number, number];
                  setCursor({ year: y, month: m - 1 });
                  setView('days');
                }}
              >
                {t(mode === 'datetime' ? 'date_picker.now' : 'date_picker.today')}
              </Button>
              {mode === 'datetime' ? (
                <Button type="button" size="sm" onClick={() => setOpen(false)}>
                  {t('date_picker.done')}
                </Button>
              ) : null}
            </div>
          </div>
        </PopoverContent>
      </Popover>
      {clearable && value && !disabled ? (
        <button
          type="button"
          className="absolute right-2 rounded p-0.5 text-muted-foreground hover:text-foreground"
          aria-label={t('date_picker.clear')}
          onClick={() => onChange('')}
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

function NavButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-7"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

function CellButton({
  active,
  disabled,
  className,
  onClick,
  children,
}: {
  active?: boolean;
  disabled?: boolean;
  className?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'h-8 rounded-md text-sm hover:bg-accent disabled:pointer-events-none disabled:opacity-30',
        active && 'bg-primary text-primary-foreground hover:bg-primary',
        className,
      )}
    >
      {children}
    </button>
  );
}

function DayGrid({
  year,
  month,
  first,
  weekdays,
  today,
  selected,
  outOfRange,
  onPick,
}: {
  year: number;
  month: number;
  first: number;
  weekdays: string[];
  today: string;
  selected: string;
  outOfRange: (iso: string) => boolean;
  onPick: (iso: string) => void;
}) {
  const lead = (new Date(Date.UTC(year, month, 1)).getUTCDay() - first + 7) % 7;
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: days }, (_, i) => i + 1),
  ];
  return (
    <div className="grid grid-cols-7 gap-0.5 text-center">
      {weekdays.map((name, i) => (
        <span key={i} className="py-1 text-xs text-muted-foreground">
          {name}
        </span>
      ))}
      {cells.map((day, i) => {
        if (day === null) return <span key={`lead-${i}`} />;
        const iso = isoDay(year, month, day);
        return (
          <CellButton
            key={iso}
            active={iso === selected}
            disabled={outOfRange(iso)}
            className={cn(iso === today && iso !== selected && 'font-semibold underline')}
            onClick={() => onPick(iso)}
          >
            {day}
          </CellButton>
        );
      })}
    </div>
  );
}
