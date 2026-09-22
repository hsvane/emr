/**
 * Calendar views for posts (spec §13.7). Days are computed in the publishing time zone so a post
 * scheduled for 23:30 in Madrid lands on the right day regardless of where the user sits.
 */
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import type { Post } from './api';
import { PostStatusBadge } from './post-status';
import { toLocalInput } from './timezone';

export type CalendarView = 'month' | 'week';

/** The instant a post shows on: scheduled time, else creation; the same `coalesce` the API filters by. */
export function postInstant(post: Post): string {
  return post.scheduledAt ?? post.createdAt;
}

/** `YYYY-MM-DD` of an instant in the given time zone. */
export function dayKey(instant: string | Date, timeZone: string): string {
  return toLocalInput(instant, timeZone).slice(0, 10);
}

function addDays(day: string, delta: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d + delta));
  return date.toISOString().slice(0, 10);
}

function weekdayIndex(day: string, weekStartsOn: number): number {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() - weekStartsOn + 7) % 7;
}

function firstDayOfWeek(locale: string): number {
  // `Intl.Locale.getWeekInfo` is not universal yet; Sunday-first only for a few locales.
  const region = new Intl.Locale(locale).maximize().region ?? '';
  return ['US', 'CA', 'JP', 'IL', 'BR', 'MX', 'PH'].includes(region) ? 0 : 1;
}

/** The days shown for a given anchor day and view, plus the range to query (inclusive/exclusive). */
export function visibleDays(anchor: string, view: CalendarView, locale: string): string[] {
  const weekStart = firstDayOfWeek(locale);
  if (view === 'week') {
    const start = addDays(anchor, -weekdayIndex(anchor, weekStart));
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }
  const monthStart = `${anchor.slice(0, 7)}-01`;
  const start = addDays(monthStart, -weekdayIndex(monthStart, weekStart));
  const days: string[] = [];
  let day = start;
  // Always six rows so the grid does not jump between months.
  for (let i = 0; i < 42; i += 1) {
    days.push(day);
    day = addDays(day, 1);
  }
  return days;
}

export function shiftAnchor(anchor: string, view: CalendarView, delta: number): string {
  if (view === 'week') return addDays(anchor, 7 * delta);
  const [y, m] = anchor.split('-').map(Number) as [number, number];
  const date = new Date(Date.UTC(y, m - 1 + delta, 1));
  return date.toISOString().slice(0, 10);
}

const MAX_PER_DAY = 3;

export function PostsCalendar({
  view,
  days,
  today,
  anchorMonth,
  posts,
  timeZone,
  onSelect,
  onSelectDay,
}: {
  view: CalendarView;
  days: string[];
  today: string;
  anchorMonth: string;
  posts: Post[];
  timeZone: string;
  onSelect: (post: Post) => void;
  onSelectDay: (day: string) => void;
}) {
  const { t, i18n } = useTranslation('publishing');
  const byDay = new Map<string, Post[]>();
  for (const post of posts) {
    const key = dayKey(postInstant(post), timeZone);
    byDay.set(key, [...(byDay.get(key) ?? []), post]);
  }
  for (const list of byDay.values())
    list.sort((a, b) => postInstant(a).localeCompare(postInstant(b)));

  const weekdayNames = days.slice(0, 7).map((day) => {
    const [y, m, d] = day.split('-').map(Number) as [number, number, number];
    return new Intl.DateTimeFormat(i18n.language, { weekday: 'short', timeZone: 'UTC' }).format(
      new Date(Date.UTC(y, m - 1, d)),
    );
  });
  const time = new Intl.DateTimeFormat(i18n.language, {
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  });

  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="grid grid-cols-7 border-b bg-muted/40 text-center text-xs font-medium text-muted-foreground">
        {weekdayNames.map((name, i) => (
          <div key={i} className="py-1.5">
            {name}
          </div>
        ))}
      </div>
      <div className={cn('grid grid-cols-7', view === 'month' ? 'grid-rows-6' : 'grid-rows-1')}>
        {days.map((day) => {
          const list = byDay.get(day) ?? [];
          const outside = view === 'month' && !day.startsWith(anchorMonth);
          const shown = view === 'week' ? list : list.slice(0, MAX_PER_DAY);
          const hidden = list.length - shown.length;
          return (
            <div
              key={day}
              className={cn(
                'flex flex-col gap-1 border-r border-b p-1 text-xs',
                view === 'week' ? 'min-h-[320px]' : 'min-h-[92px]',
                outside ? 'bg-muted/30 text-muted-foreground' : '',
              )}
            >
              <button
                type="button"
                onClick={() => onSelectDay(day)}
                className={cn(
                  'self-start rounded px-1 font-medium hover:bg-accent',
                  day === today ? 'bg-primary text-primary-foreground hover:bg-primary' : '',
                )}
              >
                {Number(day.slice(8, 10))}
              </button>
              {shown.map((post) => (
                <button
                  key={post.id}
                  type="button"
                  onClick={() => onSelect(post)}
                  className="flex items-center gap-1 truncate rounded border bg-background px-1 py-0.5 text-left hover:bg-accent"
                  title={post.body ?? ''}
                >
                  <PostStatusBadge status={post.status} compact />
                  <span className="tabular-nums text-muted-foreground">
                    {time.format(new Date(postInstant(post)))}
                  </span>
                  <span className="truncate">{post.body ?? t('composer.media')}</span>
                </button>
              ))}
              {hidden > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 justify-start px-1 text-xs"
                  onClick={() => onSelectDay(day)}
                >
                  {t('calendar.more', { count: hidden })}
                </Button>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
