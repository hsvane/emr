/**
 * Media for a post comes from the file manager (spec §11.5): pick existing images and videos or
 * upload new ones. Thumbnails use short-lived inline URLs, the same the file manager renders.
 */
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Film, ImageIcon, Loader2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorAlert } from '@/components/form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  fileKeys,
  filesQuery,
  fileUrlQuery,
  uploadFile,
  type FileRecord,
} from '@/features/files/api';
import { useFormatters } from '@/lib/format';
import { cn } from '@/lib/utils';

export function mediaKind(mime: string): 'image' | 'video' | 'other' {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  return 'other';
}

/** Thumbnail of a file by id; videos render a `<video>` so the browser draws a first frame. */
export function MediaThumb({
  id,
  mime,
  className,
}: {
  id: string;
  mime?: string | undefined;
  className?: string;
}) {
  const url = useQuery(fileUrlQuery(id));
  const kind = mime ? mediaKind(mime) : 'image';
  if (!url.data) {
    return <Skeleton className={cn('aspect-square w-full rounded-md', className)} />;
  }
  if (kind === 'video') {
    return (
      <video
        src={url.data.url}
        muted
        playsInline
        preload="metadata"
        className={cn('aspect-square w-full rounded-md bg-muted object-cover', className)}
      />
    );
  }
  return (
    <img
      src={url.data.url}
      alt=""
      loading="lazy"
      className={cn('aspect-square w-full rounded-md bg-muted object-cover', className)}
    />
  );
}

function FileTile({
  file,
  selected,
  disabled,
  onToggle,
}: {
  file: FileRecord;
  selected: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  const format = useFormatters();
  const kind = mediaKind(file.mime);
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled && !selected}
      aria-pressed={selected}
      className={cn(
        'group relative overflow-hidden rounded-md border text-left transition',
        selected ? 'border-primary ring-2 ring-primary/40' : 'hover:border-foreground/40',
        disabled && !selected ? 'opacity-50' : '',
      )}
    >
      <MediaThumb id={file.id} mime={file.mime} />
      <span className="absolute top-1 left-1 rounded bg-background/80 p-0.5 text-muted-foreground">
        {kind === 'video' ? <Film className="size-3.5" /> : <ImageIcon className="size-3.5" />}
      </span>
      {selected ? (
        <span className="absolute top-1 right-1 rounded-full bg-primary p-0.5 text-primary-foreground">
          <Check className="size-3.5" />
        </span>
      ) : null}
      <span className="block truncate px-1.5 py-1 text-xs" title={file.originalName}>
        {file.originalName}
        <span className="block text-muted-foreground">{format.bytes(file.size)}</span>
      </span>
    </button>
  );
}

export function MediaPickerDialog({
  open,
  onOpenChange,
  selected,
  max,
  onChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selected: readonly string[];
  max: number;
  /** Selected ids plus the mime of every known file, so the composer can tell videos apart. */
  onChange: (ids: string[], mimes: Record<string, string>) => void;
}) {
  const { t } = useTranslation('publishing');
  const { t: tc } = useTranslation();
  const queryClient = useQueryClient();
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState<string[]>([...selected]);
  const [uploaded, setUploaded] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // Images and videos only; the file manager filters by one mime prefix, so two lists are merged.
  const images = useInfiniteQuery({
    ...filesQuery({ q: q || undefined, mime: 'image/' }),
    enabled: open,
  });
  const videos = useInfiniteQuery({
    ...filesQuery({ q: q || undefined, mime: 'video/' }),
    enabled: open,
  });
  const files = [...(images.data?.pages ?? []), ...(videos.data?.pages ?? [])]
    .flatMap((page) => page.items)
    .filter((file) => !file.deletedAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const loading = images.isLoading || videos.isLoading;
  const hasMore = images.hasNextPage || videos.hasNextPage;

  const toggle = (id: string) =>
    setDraft((current) => {
      if (current.includes(id)) return current.filter((x) => x !== id);
      return current.length >= max ? current : [...current, id];
    });

  const onUpload = async (list: FileList | null) => {
    if (!list?.length) return;
    setUploadError(null);
    try {
      for (const file of Array.from(list)) {
        if (mediaKind(file.type) === 'other') continue;
        setUploading(file.name);
        const record = await uploadFile(file);
        setUploaded((current) => ({ ...current, [record.id]: record.mime }));
        setDraft((current) => (current.length >= max ? current : [...current, record.id]));
      }
      await queryClient.invalidateQueries({ queryKey: fileKeys.all });
    } catch (error) {
      setUploadError(error);
    } finally {
      setUploading(null);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft([...selected]);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('composer.media_dialog_title')}</DialogTitle>
          <DialogDescription>{t('composer.media_dialog_description')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder={t('composer.media_search')}
            aria-label={t('composer.media_search')}
            className="max-w-xs"
          />
          <input
            ref={fileInput}
            type="file"
            accept="image/*,video/*"
            multiple
            hidden
            onChange={(event) => void onUpload(event.target.files)}
          />
          <Button
            type="button"
            variant="outline"
            disabled={uploading !== null || draft.length >= max}
            onClick={() => fileInput.current?.click()}
          >
            {uploading ? <Loader2 className="animate-spin" /> : <Upload />}
            {uploading ? t('composer.uploading', { name: uploading }) : t('composer.upload')}
          </Button>
          <span className="ml-auto text-xs text-muted-foreground">
            {draft.length} / {max}
          </span>
        </div>
        <ErrorAlert error={uploadError ?? images.error ?? videos.error} />
        <div className="max-h-[50vh] overflow-y-auto">
          {loading ? (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {Array.from({ length: 10 }, (_, i) => (
                <Skeleton key={i} className="aspect-square rounded-md" />
              ))}
            </div>
          ) : files.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {t('composer.media_empty')}
            </p>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {files.map((file) => (
                <FileTile
                  key={file.id}
                  file={file}
                  selected={draft.includes(file.id)}
                  disabled={draft.length >= max}
                  onToggle={() => toggle(file.id)}
                />
              ))}
            </div>
          )}
          {hasMore ? (
            <div className="pt-3 text-center">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (images.hasNextPage) void images.fetchNextPage();
                  if (videos.hasNextPage) void videos.fetchNextPage();
                }}
              >
                {tc('actions.load_more')}
              </Button>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {tc('actions.cancel')}
          </Button>
          <Button
            type="button"
            onClick={() => {
              const mimes = { ...uploaded };
              for (const file of files) mimes[file.id] = file.mime;
              onChange(draft, mimes);
              onOpenChange(false);
            }}
          >
            {tc('actions.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
