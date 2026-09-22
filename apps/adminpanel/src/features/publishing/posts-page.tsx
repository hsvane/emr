/**
 * Posts page (spec §13.7): month and week calendars plus a filterable list, the composer and the
 * detail sheet. Calendar days follow `publishing.default_timezone`; a user who cannot read
 * settings gets the browser time zone and is told so in the composer.
 */
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorAlert, PageHeader } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/features/auth/session';
import { channelsQuery } from '@/features/channels/api';
import { settingsQuery } from '@/features/settings/api';
import { isTimezone, useFormatters } from '@/lib/format';
import { publicConfigQuery } from '@/lib/queries';
import { cn } from '@/lib/utils';

import {
  POST_STATUSES,
  postKeys,
  postsQuery,
  type Post,
  type PostFilters,
  type PostStatus,
} from './api';
import {
  dayKey,
  postInstant,
  PostsCalendar,
  shiftAnchor,
  visibleDays,
  type CalendarView,
} from './calendar';
import { PostComposer } from './post-composer';
import { PostDetailSheet } from './post-detail';
import { isPublishingChannel, PostStatusBadge, useTargetLabel } from './post-status';
import { browserTimezone, fromLocalInput } from './timezone';

type View = CalendarView | 'list';

const VIEWS: readonly View[] = ['month', 'week', 'list'];

function usePublishingTimezone(): { timezone: string; source: 'tenant' | 'browser' } {
  const { can } = useAuth();
  const settings = useQuery({ ...settingsQuery(), enabled: can('settings.read') });
  const raw = settings.data?.find(
    (setting) => setting.key === 'publishing.default_timezone',
  )?.value;
  if (typeof raw === 'string' && isTimezone(raw)) return { timezone: raw, source: 'tenant' };
  return { timezone: browserTimezone(), source: 'browser' };
}

export function PostsPage() {
  const { t, i18n } = useTranslation('publishing');
  const { t: tc } = useTranslation();
  const { t: te } = useTranslation('enums');
  const { can } = useAuth();
  const format = useFormatters();
  const queryClient = useQueryClient();
  const targetLabel = useTargetLabel();
  const { timezone, source } = usePublishingTimezone();
  const config = useQuery(publicConfigQuery());
  const channels = useQuery(channelsQuery());
  const publishingChannels = useMemo(
    () => (channels.data ?? []).filter(isPublishingChannel),
    [channels.data],
  );

  const [view, setView] = useState<View>('month');
  const today = dayKey(new Date(), timezone);
  const [anchor, setAnchor] = useState(today);
  const [focusDay, setFocusDay] = useState<string | null>(null);
  const [filters, setFilters] = useState<PostFilters>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [composer, setComposer] = useState<{ open: boolean; post?: Post; later?: boolean }>({
    open: false,
  });

  const days = useMemo(
    () => (view === 'list' ? [] : visibleDays(anchor, view, i18n.language)),
    [anchor, view, i18n.language],
  );
  const range = useMemo<PostFilters>(() => {
    const first = days[0];
    const last = days[days.length - 1];
    if (!first || !last) return filters;
    const from = fromLocalInput(`${first}T00:00`, timezone);
    const to = fromLocalInput(`${last}T23:59`, timezone);
    return {
      ...(from ? { from: from.toISOString() } : {}),
      ...(to ? { to: new Date(to.getTime() + 59_999).toISOString() } : {}),
    };
  }, [days, filters, timezone]);

  const posts = useInfiniteQuery(postsQuery(range));
  const items = useMemo(
    () => (posts.data?.pages ?? []).flatMap((page) => page.items),
    [posts.data],
  );
  // The calendar wants every post in the visible range, not just the first page.
  useEffect(() => {
    if (view !== 'list' && posts.hasNextPage && !posts.isFetchingNextPage)
      void posts.fetchNextPage();
  }, [view, posts]);

  const onSaved = async (post: Post) => {
    queryClient.setQueryData(postKeys.detail(post.id), post);
    await queryClient.invalidateQueries({ queryKey: postKeys.all });
  };

  const openComposer = (post?: Post, later = false) =>
    setComposer(post ? { open: true, post, later } : { open: true });

  const monthTitle = new Intl.DateTimeFormat(i18n.language, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${anchor.slice(0, 7)}-01T00:00:00Z`));
  const weekTitle =
    days.length === 7
      ? `${format.date(new Date(`${days[0]}T12:00:00Z`))} – ${format.date(new Date(`${days[6]}T12:00:00Z`))}`
      : '';
  const focused = focusDay
    ? items.filter((post) => dayKey(postInstant(post), timezone) === focusDay)
    : [];

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          can('posts.write') ? (
            <Button onClick={() => openComposer()}>
              <Plus /> {t('new_post')}
            </Button>
          ) : null
        }
      />

      {config.data && !config.data.meta.enabled ? (
        <Alert>
          <CalendarDays />
          <AlertDescription>{t('meta_disabled')}</AlertDescription>
        </Alert>
      ) : null}
      {channels.isSuccess && publishingChannels.length === 0 ? (
        <Alert>
          <CalendarDays />
          <AlertDescription>{t('no_channels')}</AlertDescription>
        </Alert>
      ) : null}
      <ErrorAlert error={posts.error ?? channels.error} />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border p-0.5" role="tablist">
          {VIEWS.map((option) => (
            <button
              key={option}
              type="button"
              role="tab"
              aria-selected={view === option}
              onClick={() => setView(option)}
              className={cn(
                'rounded px-3 py-1 text-sm',
                view === option ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
              )}
            >
              {t(`views.${option}`)}
            </button>
          ))}
        </div>
        {view !== 'list' ? (
          <>
            <Button variant="outline" size="sm" onClick={() => setAnchor(today)}>
              {t('calendar.today')}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('calendar.previous')}
              onClick={() => setAnchor((current) => shiftAnchor(current, view, -1))}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('calendar.next')}
              onClick={() => setAnchor((current) => shiftAnchor(current, view, 1))}
            >
              <ChevronRight />
            </Button>
            <span className="text-sm font-medium capitalize">
              {view === 'month' ? monthTitle : weekTitle}
            </span>
          </>
        ) : (
          <>
            <select
              className="h-9 rounded-md border bg-background px-2 text-sm"
              aria-label={t('list.status')}
              value={filters.status ?? ''}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  status: (event.target.value || undefined) as PostStatus | undefined,
                }))
              }
            >
              <option value="">{t('list.filter_status')}</option>
              {POST_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {te(`post_status.${status}`)}
                </option>
              ))}
            </select>
            <select
              className="h-9 rounded-md border bg-background px-2 text-sm"
              aria-label={t('list.targets')}
              value={filters.channel ?? ''}
              onChange={(event) =>
                setFilters((current) => ({ ...current, channel: event.target.value || undefined }))
              }
            >
              <option value="">{t('list.filter_channel')}</option>
              {publishingChannels.map((channel) => (
                <option key={channel.id} value={channel.id}>
                  {channel.name}
                </option>
              ))}
            </select>
          </>
        )}
      </div>

      {posts.isLoading ? (
        <Skeleton className="h-96 w-full" />
      ) : view === 'list' ? (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('list.status')}</TableHead>
                <TableHead>{t('composer.body')}</TableHead>
                <TableHead>{t('list.when')}</TableHead>
                <TableHead>{t('list.targets')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                    {t('list.empty')}
                  </TableCell>
                </TableRow>
              ) : (
                items.map((post) => (
                  <TableRow
                    key={post.id}
                    className="cursor-pointer"
                    onClick={() => setSelected(post.id)}
                  >
                    <TableCell>
                      <PostStatusBadge status={post.status} />
                    </TableCell>
                    <TableCell className="max-w-md truncate">
                      {post.body ?? `(${t('composer.media')})`}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {format.dateTime(postInstant(post))}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {post.targets.map((target) => targetLabel(target)).join(', ')}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          {posts.hasNextPage ? (
            <div className="border-t p-2 text-center">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void posts.fetchNextPage()}
                disabled={posts.isFetchingNextPage}
              >
                {tc('actions.load_more')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <PostsCalendar
            view={view}
            days={days}
            today={today}
            anchorMonth={anchor.slice(0, 7)}
            posts={items}
            timeZone={timezone}
            onSelect={(post) => setSelected(post.id)}
            onSelectDay={(day) => setFocusDay((current) => (current === day ? null : day))}
          />
          {focusDay ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {format.date(new Date(`${focusDay}T12:00:00Z`))}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {focused.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('calendar.empty_day')}</p>
                ) : (
                  focused.map((post) => (
                    <button
                      key={post.id}
                      type="button"
                      onClick={() => setSelected(post.id)}
                      className="flex w-full items-center gap-3 rounded-md border px-3 py-2 text-left text-sm hover:bg-accent"
                    >
                      <PostStatusBadge status={post.status} />
                      <span className="tabular-nums text-muted-foreground">
                        {format.dateTime(postInstant(post))}
                      </span>
                      <span className="truncate">{post.body ?? `(${t('composer.media')})`}</span>
                    </button>
                  ))
                )}
              </CardContent>
            </Card>
          ) : null}
        </>
      )}

      <PostComposer
        open={composer.open}
        onOpenChange={(open) => setComposer((current) => ({ ...current, open }))}
        post={composer.post}
        initialWhen={composer.later ? 'later' : undefined}
        channels={publishingChannels}
        timezone={timezone}
        timezoneSource={source}
        canPublish={can('posts.publish')}
        onSaved={(post) => void onSaved(post)}
      />
      <PostDetailSheet
        postId={selected}
        onOpenChange={(open) => !open && setSelected(null)}
        onEdit={(post) => {
          setSelected(null);
          openComposer(post);
        }}
        onSchedule={(post) => {
          setSelected(null);
          openComposer(post, true);
        }}
      />
    </div>
  );
}
