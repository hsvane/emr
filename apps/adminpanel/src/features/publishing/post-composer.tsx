/**
 * Post composer (spec §13.7, §16.2): text, media from the file manager, link preview derived
 * from the first URL in the text, target picker, per-network preview, author-time validation
 * against the media policy of every target, and a schedule picker in the tenant's time zone.
 * Saving always goes through `/v1/posts`; publishing and scheduling are separate calls so that
 * a 422 from the policy lands on the same issue list as the "Check" button.
 */
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Film, ImagePlus, Link2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { DatePicker } from '@/components/date-picker';
import { ErrorAlert, Field, SubmitButton } from '@/components/form';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Channel } from '@/features/channels/api';
import { filesQuery } from '@/features/files/api';
import { isApiError, problemOf } from '@/lib/request';
import { cn } from '@/lib/utils';

import {
  extractLink,
  POST_BODY_MAX,
  POST_MEDIA_MAX,
  postsApi,
  type Post,
  type PostDraft,
  type PostIssue,
} from './api';
import { MediaPickerDialog, MediaThumb, mediaKind } from './media-picker';
import { useChannelTypeLabel } from './post-status';
import { fromLocalInput, toLocalInput } from './timezone';

type When = 'now' | 'later';

export interface ComposerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Editing an existing draft / scheduled / failed post; absent for a new one. */
  post?: Post | undefined;
  /** Forces the "later" mode when opened from the detail's Schedule action. */
  initialWhen?: When | undefined;
  channels: Channel[];
  timezone: string;
  timezoneSource: 'tenant' | 'browser';
  canPublish: boolean;
  onSaved: (post: Post) => void;
}

/** A 422 `post_invalid` carries one field error per issue; map them back to issues. */
function issuesOf(error: unknown): PostIssue[] {
  if (!isApiError(error, 'post_invalid')) return [];
  return (problemOf(error)?.errors ?? []).map((item) => {
    const [scope, first, second] = item.path.split('.');
    return {
      code: item.code,
      message: item.message,
      ...(scope === 'targets' && first ? { channelId: first } : {}),
      ...(scope === 'targets' && second ? { fileId: second } : {}),
      ...(scope === 'media' && first ? { fileId: first } : {}),
    };
  });
}

function defaultLocal(timezone: string): string {
  const next = new Date(Date.now() + 60 * 60 * 1000);
  next.setMinutes(0, 0, 0);
  return toLocalInput(next, timezone);
}

export function PostComposer(props: ComposerProps) {
  const { t } = useTranslation('publishing');
  // The form is mounted per opening (and per post), so its state starts fresh every time.
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            {props.post ? t('composer.title_edit') : t('composer.title_new')}
          </DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        {props.open ? <ComposerForm key={props.post?.id ?? 'new'} {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function ComposerForm({
  open,
  onOpenChange,
  post,
  initialWhen,
  channels,
  timezone,
  timezoneSource,
  canPublish,
  onSaved,
}: ComposerProps) {
  const { t } = useTranslation('publishing');
  const { t: tc } = useTranslation();
  const typeLabel = useChannelTypeLabel();

  const [body, setBody] = useState(post?.body ?? '');
  const [media, setMedia] = useState<string[]>(post?.media ?? []);
  const [targets, setTargets] = useState<string[]>(
    post?.targets.map((target) => target.channelId) ?? [],
  );
  const [when, setWhen] = useState<When>(initialWhen ?? (post?.scheduledAt ? 'later' : 'now'));
  const [scheduledLocal, setScheduledLocal] = useState(() =>
    post?.scheduledAt ? toLocalInput(post.scheduledAt, timezone) : defaultLocal(timezone),
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [issues, setIssues] = useState<PostIssue[] | null>(null);
  const [error, setError] = useState<unknown>(null);

  const link = extractLink(body);
  const scheduledAt = when === 'later' ? fromLocalInput(scheduledLocal, timezone) : undefined;
  // "In the past" is left to the API (422 `scheduled_at_past`), which lands in the error alert.
  const scheduleInvalid = when === 'later' && !scheduledAt;

  // Mime types drive the previews (carousel vs reel) and how thumbnails render. The picker reports
  // the mime of what it selected; for a post being edited, the list of videos fills the gaps.
  const [mimes, setMimes] = useState<Record<string, string>>({});
  const videos = useInfiniteQuery({
    ...filesQuery({ mime: 'video/' }),
    enabled: open && media.length > 0,
  });
  const knownMimes = useMemo(() => {
    const map: Record<string, string> = {};
    for (const page of videos.data?.pages ?? [])
      for (const file of page.items) map[file.id] = file.mime;
    return { ...map, ...mimes };
  }, [videos.data, mimes]);
  const mimeOf = (id: string): string | undefined => knownMimes[id];
  const hasVideo = media.some((id) => {
    const mime = mimeOf(id);
    return mime ? mediaKind(mime) === 'video' : false;
  });

  const selectedChannels = channels.filter((channel) => targets.includes(channel.id));
  const channelName = (id: string) =>
    channels.find((channel) => channel.id === id)?.name ?? id.slice(0, 8);

  const draft = (): PostDraft => ({
    body: body.trim() ? body : null,
    media,
    targets,
    ...(post?.status === 'scheduled'
      ? { scheduledAt: when === 'later' && scheduledAt ? scheduledAt.toISOString() : null }
      : {}),
  });

  const save = async (): Promise<Post> => {
    setError(null);
    setIssues(null);
    return post ? postsApi.update(post.id, draft()) : postsApi.create(draft());
  };

  const withIssues = async (run: () => Promise<Post | void>) => {
    try {
      const result = await run();
      if (result) onSaved(result);
    } catch (caught) {
      const found = issuesOf(caught);
      if (found.length) setIssues(found);
      else setError(caught);
    }
  };

  const saveDraft = useMutation({
    mutationFn: () =>
      withIssues(async () => {
        const saved = await save();
        onOpenChange(false);
        return saved;
      }),
  });
  const check = useMutation({
    mutationFn: () =>
      withIssues(async () => {
        const saved = await save();
        const validation = await postsApi.validate(saved.id);
        setIssues(validation.issues);
        onSaved(saved);
      }),
  });
  const submit = useMutation({
    mutationFn: () =>
      withIssues(async () => {
        const saved = await save();
        const result =
          when === 'later' && scheduledAt
            ? await postsApi.schedule(saved.id, scheduledAt.toISOString())
            : await postsApi.publish(saved.id);
        onOpenChange(false);
        return result;
      }),
  });
  const busy = saveDraft.isPending || check.isPending || submit.isPending;

  const toggleTarget = (id: string) =>
    setTargets((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );

  return (
    <>
      <form
        className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
        onSubmit={(event) => {
          event.preventDefault();
          if (canPublish) submit.mutate();
          else saveDraft.mutate();
        }}
      >
        <div className="space-y-5">
          <ErrorAlert error={error} />
          {issues && issues.length === 0 ? (
            <Alert>
              <CheckCircle2 />
              <AlertTitle>{t('composer.valid')}</AlertTitle>
            </Alert>
          ) : null}
          {issues && issues.length > 0 ? (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertTitle>{t('composer.issues_title')}</AlertTitle>
              <AlertDescription>
                <ul className="list-disc space-y-1 pl-4">
                  {issues.map((issue, index) => (
                    <li
                      key={`${issue.code}-${issue.channelId ?? ''}-${issue.fileId ?? ''}-${index}`}
                    >
                      {issue.channelId
                        ? t('composer.issue_for_channel', {
                            channel: channelName(issue.channelId),
                            message: issue.message,
                          })
                        : issue.message}
                    </li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}

          <Field
            label={t('composer.body')}
            hint={t('composer.characters', { count: body.length, max: POST_BODY_MAX })}
          >
            {(props) => (
              <Textarea
                {...props}
                value={body}
                maxLength={POST_BODY_MAX}
                rows={6}
                placeholder={t('composer.body_placeholder')}
                onChange={(event) => setBody(event.target.value)}
              />
            )}
          </Field>

          <div className="grid gap-1.5">
            <Label>{t('composer.media')}</Label>
            <div className="flex flex-wrap gap-2">
              {media.map((id) => (
                <div key={id} className="relative size-20">
                  <MediaThumb id={id} mime={mimeOf(id)} className="size-20" />
                  <button
                    type="button"
                    aria-label={t('composer.remove_media')}
                    className="absolute -top-1.5 -right-1.5 rounded-full border bg-background p-0.5 shadow"
                    onClick={() => setMedia((current) => current.filter((x) => x !== id))}
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                className="size-20 flex-col gap-1"
                disabled={media.length >= POST_MEDIA_MAX}
                onClick={() => setPickerOpen(true)}
              >
                <ImagePlus />
                <span className="text-xs">{t('composer.add_media')}</span>
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {t('composer.media_hint', { max: POST_MEDIA_MAX })}
            </p>
          </div>

          <div className="grid gap-1.5">
            <Label>{t('composer.link_preview')}</Label>
            {link ? (
              <a
                href={link}
                target="_blank"
                rel="noreferrer noopener"
                className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-accent"
              >
                <Link2 className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{link}</span>
              </a>
            ) : (
              <p className="text-xs text-muted-foreground">{t('composer.link_none')}</p>
            )}
          </div>

          <fieldset className="grid gap-1.5">
            <legend className="text-sm font-medium">{t('composer.targets')}</legend>
            {channels.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t('no_channels')}</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {channels.map((channel) => {
                  const inactive = channel.status !== 'active';
                  return (
                    <label
                      key={channel.id}
                      className={cn(
                        'flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm',
                        targets.includes(channel.id) ? 'border-primary bg-primary/5' : '',
                        inactive ? 'opacity-60' : '',
                      )}
                    >
                      <Checkbox
                        checked={targets.includes(channel.id)}
                        onCheckedChange={() => toggleTarget(channel.id)}
                      />
                      {channel.picture ? (
                        <img
                          src={channel.picture}
                          alt=""
                          className="size-7 rounded-full object-cover"
                        />
                      ) : null}
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{channel.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {typeLabel(channel.type)}
                          {inactive ? ` · ${tc(`channels:${channel.status}`)}` : ''}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            <p className="text-xs text-muted-foreground">{t('composer.targets_hint')}</p>
          </fieldset>

          <fieldset className="grid gap-2">
            <legend className="text-sm font-medium">{t('composer.schedule')}</legend>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="when"
                  checked={when === 'now'}
                  onChange={() => setWhen('now')}
                />
                {t('composer.schedule_now')}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="when"
                  checked={when === 'later'}
                  onChange={() => setWhen('later')}
                />
                {t('composer.schedule_later')}
              </label>
            </div>
            {when === 'later' ? (
              <Field
                label={t('composer.schedule_at')}
                error={scheduleInvalid ? tc('validation:required') : undefined}
                hint={
                  timezoneSource === 'tenant'
                    ? t('composer.timezone_hint', { timezone })
                    : t('composer.timezone_browser_hint', { timezone })
                }
              >
                {(props) => (
                  <DatePicker
                    {...props}
                    mode="datetime"
                    value={scheduledLocal}
                    onChange={setScheduledLocal}
                    className="max-w-xs"
                  />
                )}
              </Field>
            ) : null}
          </fieldset>
        </div>

        <aside className="space-y-4">
          <h3 className="text-sm font-medium">{t('composer.preview')}</h3>
          {selectedChannels.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t('composer.preview_empty')}</p>
          ) : (
            selectedChannels.map((channel) => (
              <NetworkPreview
                key={channel.id}
                channel={channel}
                body={body}
                link={link}
                media={media}
                hasVideo={hasVideo}
                mimeOf={mimeOf}
              />
            ))
          )}
        </aside>

        <DialogFooter className="lg:col-span-2">
          <Button type="button" variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
            {tc('actions.cancel')}
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => check.mutate()}>
            {t('composer.validate')}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => saveDraft.mutate()}
          >
            {post ? t('composer.save') : t('composer.save_draft')}
          </Button>
          {canPublish ? (
            <SubmitButton
              busy={submit.isPending}
              disabled={busy || scheduleInvalid || targets.length === 0}
            >
              {when === 'later' ? t('actions.schedule') : t('composer.publish')}
            </SubmitButton>
          ) : null}
        </DialogFooter>
      </form>
      <MediaPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        selected={media}
        max={POST_MEDIA_MAX}
        onChange={(ids, records) => {
          setMedia(ids);
          setMimes((current) => ({ ...current, ...records }));
        }}
      />
    </>
  );
}

/** A rough rendition of how each network lays the post out; not pixel-accurate by design. */
function NetworkPreview({
  channel,
  body,
  link,
  media,
  hasVideo,
  mimeOf,
}: {
  channel: Channel;
  body: string;
  link: string | undefined;
  media: string[];
  hasVideo: boolean;
  mimeOf: (id: string) => string | undefined;
}) {
  const { t } = useTranslation('publishing');
  const instagram = channel.type === 'instagram';
  const kindLabel =
    instagram && hasVideo
      ? t('composer.preview_reel')
      : media.length > 1
        ? t('composer.preview_carousel')
        : null;
  return (
    <div className="overflow-hidden rounded-lg border text-sm">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        {channel.picture ? (
          <img src={channel.picture} alt="" className="size-8 rounded-full object-cover" />
        ) : (
          <span className="size-8 rounded-full bg-muted" />
        )}
        <div className="min-w-0">
          <div className="truncate font-medium">{channel.name}</div>
          <div className="text-xs text-muted-foreground">
            {instagram ? t('composer.preview_instagram') : t('composer.preview_facebook')}
            {kindLabel ? ` · ${kindLabel}` : ''}
          </div>
        </div>
      </div>
      {instagram ? (
        <>
          {media[0] ? (
            <MediaThumb
              id={media[0]}
              mime={mimeOf(media[0])}
              className="aspect-square rounded-none"
            />
          ) : (
            <div className="flex aspect-square items-center justify-center bg-muted text-muted-foreground">
              <Film className="size-6" />
            </div>
          )}
          {body ? (
            <p className="px-3 py-2 whitespace-pre-wrap">
              <span className="font-medium">{channel.name}</span> {body}
            </p>
          ) : null}
        </>
      ) : (
        <>
          {body ? <p className="px-3 py-2 whitespace-pre-wrap">{body}</p> : null}
          {media.length > 0 ? (
            <div className={cn('grid gap-0.5', media.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
              {media.slice(0, 4).map((id) => (
                <MediaThumb key={id} id={id} mime={mimeOf(id)} className="rounded-none" />
              ))}
            </div>
          ) : null}
          {link && media.length === 0 ? (
            <div className="border-t bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
              <Link2 className="mr-1 inline size-3" />
              {link}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
