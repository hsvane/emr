/**
 * Post detail (spec §13.7, §13.8): status, per-target outcome with the remote id and the
 * localized error, insights from the last refresh, and the lifecycle actions. Publish, schedule,
 * cancel and retry need `posts.publish`; edit and delete need `posts.write`.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  ExternalLink,
  Pencil,
  RotateCcw,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { useConfirm } from '@/components/confirm-dialog';
import { ErrorAlert } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/session';
import { useFormatters } from '@/lib/format';

import { postKeys, postQuery, postsApi, type Post, type PostTarget } from './api';
import { MediaThumb } from './media-picker';
import { PostStatusBadge, TargetStatusBadge, useChannelTypeLabel } from './post-status';

const INSIGHT_KEYS = ['impressions', 'reach', 'engagement', 'likes', 'comments', 'saves'] as const;

export function PostDetailSheet({
  postId,
  onOpenChange,
  onEdit,
  onSchedule,
}: {
  postId: string | null;
  onOpenChange: (open: boolean) => void;
  onEdit: (post: Post) => void;
  /** Opens the composer in "later" mode so the user picks the time there. */
  onSchedule: (post: Post) => void;
}) {
  const { t } = useTranslation('publishing');
  const { can } = useAuth();
  const format = useFormatters();
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const query = useQuery({ ...postQuery(postId ?? ''), enabled: postId !== null });
  const post = query.data;

  const refresh = async (updated?: Post) => {
    if (updated) queryClient.setQueryData(postKeys.detail(updated.id), updated);
    await queryClient.invalidateQueries({ queryKey: postKeys.all });
  };

  const publish = useMutation({
    mutationFn: async (id: string) => {
      if (
        !(await confirm({ title: t('actions.publish'), description: t('actions.publish_confirm') }))
      )
        return;
      await refresh(await postsApi.publish(id));
    },
  });
  const cancel = useMutation({
    mutationFn: async (id: string) => {
      if (
        !(await confirm({ title: t('actions.cancel'), description: t('actions.cancel_confirm') }))
      )
        return;
      await refresh(await postsApi.cancel(id));
    },
  });
  const retry = useMutation({
    mutationFn: async (id: string) => {
      if (!(await confirm({ title: t('actions.retry'), description: t('actions.retry_confirm') })))
        return;
      await refresh(await postsApi.retry(id));
    },
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const ok = await confirm({
        title: t('actions.delete'),
        description: t('actions.delete_confirm'),
        confirmLabel: t('actions.delete'),
        destructive: true,
      });
      if (!ok) return;
      await postsApi.remove(id);
      queryClient.removeQueries({ queryKey: postKeys.detail(id) });
      await queryClient.invalidateQueries({ queryKey: postKeys.all });
      onOpenChange(false);
    },
  });
  const busy = publish.isPending || cancel.isPending || retry.isPending || remove.isPending;
  const actionError = publish.error ?? cancel.error ?? retry.error ?? remove.error;

  const editable = post ? ['draft', 'scheduled', 'failed'].includes(post.status) : false;
  const publishable = editable && (post?.targets.length ?? 0) > 0;
  const retryable = post ? ['failed', 'partially_failed'].includes(post.status) : false;
  const deletable = post ? post.status !== 'publishing' : false;
  const canWrite = can('posts.write');
  const canPublish = can('posts.publish');

  const publishedAt = post?.targets
    .map((target) => target.publishedAt)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1);

  return (
    <Sheet open={postId !== null} onOpenChange={(open) => !busy && onOpenChange(open)}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            {t('detail.title')}
            {post ? <PostStatusBadge status={post.status} /> : null}
          </SheetTitle>
          <SheetDescription>
            {post ? `${t('detail.created')} ${format.dateTime(post.createdAt)}` : ''}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-5 px-4 pb-4">
          <ErrorAlert error={query.error ?? actionError} />
          {query.isLoading || !post ? (
            <div className="space-y-3">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : (
            <>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                {post.scheduledAt ? (
                  <>
                    <dt className="text-muted-foreground">{t('detail.scheduled_for')}</dt>
                    <dd>{format.dateTime(post.scheduledAt)}</dd>
                  </>
                ) : null}
                {publishedAt ? (
                  <>
                    <dt className="text-muted-foreground">{t('detail.published_at')}</dt>
                    <dd>{format.dateTime(publishedAt)}</dd>
                  </>
                ) : null}
                {post.link ? (
                  <>
                    <dt className="text-muted-foreground">{t('detail.link')}</dt>
                    <dd className="truncate">
                      <a
                        href={post.link}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="underline"
                      >
                        {post.link}
                      </a>
                    </dd>
                  </>
                ) : null}
              </dl>

              {post.body ? <p className="text-sm whitespace-pre-wrap">{post.body}</p> : null}

              {post.media.length > 0 ? (
                <section className="space-y-2">
                  <h3 className="text-sm font-medium">{t('detail.media')}</h3>
                  <div className="flex flex-wrap gap-2">
                    {post.media.map((id) => (
                      <MediaThumb key={id} id={id} className="size-20" />
                    ))}
                  </div>
                </section>
              ) : null}

              <Separator />

              <section className="space-y-3">
                <h3 className="text-sm font-medium">{t('detail.targets')}</h3>
                {post.targets.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('detail.no_targets')}</p>
                ) : (
                  post.targets.map((target) => <TargetCard key={target.id} target={target} />)
                )}
              </section>
            </>
          )}
        </div>

        {post ? (
          <SheetFooter className="flex-row flex-wrap gap-2 border-t">
            {canWrite && editable ? (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => onEdit(post)}>
                <Pencil /> {t('actions.edit')}
              </Button>
            ) : null}
            {canPublish && publishable ? (
              <Button size="sm" disabled={busy} onClick={() => publish.mutate(post.id)}>
                <Send /> {t('actions.publish')}
              </Button>
            ) : null}
            {canPublish && publishable && post.status !== 'scheduled' ? (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => onSchedule(post)}>
                <CalendarClock /> {t('actions.schedule')}
              </Button>
            ) : null}
            {canPublish && post.status === 'scheduled' ? (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => cancel.mutate(post.id)}
              >
                <XCircle /> {t('actions.cancel')}
              </Button>
            ) : null}
            {canPublish && retryable ? (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => retry.mutate(post.id)}
              >
                <RotateCcw /> {t('actions.retry')}
              </Button>
            ) : null}
            {canWrite && deletable ? (
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto text-destructive"
                disabled={busy}
                onClick={() => remove.mutate(post.id)}
              >
                <Trash2 /> {t('actions.delete')}
              </Button>
            ) : null}
          </SheetFooter>
        ) : null}
        {dialog}
      </SheetContent>
    </Sheet>
  );
}

function TargetCard({ target }: { target: PostTarget }) {
  const { t } = useTranslation('publishing');
  const format = useFormatters();
  const typeLabel = useChannelTypeLabel();
  const insights = target.insights ?? {};
  const hasInsights = Object.keys(insights).length > 0;
  return (
    <div className="space-y-2 rounded-md border p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-medium">
            {target.channelName ?? target.channelId.slice(0, 8)}
          </div>
          {target.channelType ? (
            <div className="text-xs text-muted-foreground">{typeLabel(target.channelType)}</div>
          ) : null}
        </div>
        <TargetStatusBadge status={target.status} />
      </div>
      {target.publishedAt ? (
        <div className="text-xs text-muted-foreground">
          {t('detail.published_at')}: {format.dateTime(target.publishedAt)}
        </div>
      ) : null}
      {target.externalPostId ? (
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          <ExternalLink className="size-3" />
          {t('detail.external_id')}: <code>{target.externalPostId}</code>
        </div>
      ) : null}
      {target.error ? (
        <p className="text-xs text-destructive">
          {t('detail.error')}: {t(`errors.${target.error}`, { defaultValue: target.error })}
        </p>
      ) : null}
      {target.status === 'published' ? (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{t('detail.insights')}</span>
            {target.insightsFetchedAt ? (
              <span>
                {t('detail.insights_fetched', { when: format.ago(target.insightsFetchedAt) })}
              </span>
            ) : null}
          </div>
          {hasInsights ? (
            <dl className="grid grid-cols-3 gap-2">
              {INSIGHT_KEYS.filter((key) => insights[key] !== undefined).map((key) => (
                <div key={key} className="rounded bg-muted px-2 py-1">
                  <dt className="text-[11px] text-muted-foreground">{t(`detail.${key}`)}</dt>
                  <dd className="font-medium tabular-nums">{format.number(insights[key] ?? 0)}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-xs text-muted-foreground">{t('detail.insights_pending')}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
