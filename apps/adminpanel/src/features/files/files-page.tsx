/**
 * File manager (spec §11.5): upload with progress, filtered list with cursor pagination, preview,
 * copy URL, visibility toggle and delete (soft; purged after 30 days).
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Eye, Globe, Lock, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useConfirm } from '@/components/confirm-dialog';
import { ErrorAlert, PageHeader } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useFormatters } from '@/lib/format';
import { publicConfigQuery } from '@/lib/queries';
import { useDebounced } from '@/lib/use-debounced';

import {
  type FileFilters,
  type FileRecord,
  type FileVisibility,
  fileKeys,
  filesApi,
  filesQuery,
  fileUrlQuery,
  uploadFile,
} from './api.js';
import { useAuth } from '../auth/session.js';

const VISIBILITIES: readonly FileVisibility[] = ['private', 'public'];

interface UploadState {
  name: string;
  progress: number;
  error?: unknown;
}

export function FilesPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const formatters = useFormatters();
  const { confirm, dialog } = useConfirm();
  const [q, setQ] = useState('');
  const [visibility, setVisibility] = useState<FileVisibility | ''>('');
  const debouncedQ = useDebounced(q.trim());
  const filters: FileFilters = { q: debouncedQ || undefined, visibility: visibility || undefined };
  const publicConfig = useQuery(publicConfigQuery());
  const files = useInfiniteQuery(filesQuery(filters));
  const [uploads, setUploads] = useState<UploadState[]>([]);
  const [preview, setPreview] = useState<FileRecord | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const canWrite = can('files.write');
  const invalidate = () => queryClient.invalidateQueries({ queryKey: fileKeys.all });

  const toggleVisibility = useMutation({
    mutationFn: (file: FileRecord) =>
      filesApi.setVisibility(file.id, file.visibility === 'public' ? 'private' : 'public'),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => filesApi.remove(id),
    onSuccess: invalidate,
  });

  async function onFiles(list: FileList | null) {
    if (!list?.length) return;
    for (const file of Array.from(list)) {
      const state: UploadState = { name: file.name, progress: 0 };
      setUploads((current) => [...current, state]);
      const update = (patch: Partial<UploadState>) =>
        setUploads((current) =>
          current.map((u) => (u === state ? Object.assign(state, patch) : u)),
        );
      try {
        await uploadFile(file, { onProgress: (progress) => update({ progress }) });
        setUploads((current) => current.filter((u) => u !== state));
        await invalidate();
      } catch (error) {
        update({ error });
      }
    }
  }

  async function copyUrl(file: FileRecord) {
    const { url } = await filesApi.url(file.id, 'inline');
    await navigator.clipboard.writeText(url);
    setCopied(file.id);
    setTimeout(() => setCopied((current) => (current === file.id ? null : current)), 2000);
  }

  async function onDelete(file: FileRecord) {
    const ok = await confirm({
      title: t('files.delete_title', { name: file.originalName }),
      description: t('files.delete_confirm'),
      confirmLabel: t('files.delete'),
    });
    if (ok) remove.mutate(file.id);
  }

  const rows = files.data?.pages.flatMap((page) => page.items) ?? [];
  const maxUploadMb = publicConfig.data?.files.maxUploadMb;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('files.title')}
        description={maxUploadMb ? t('files.description', { max: maxUploadMb }) : undefined}
        actions={canWrite ? <UploadButton onFiles={onFiles} /> : null}
      />
      <ErrorAlert error={files.error ?? toggleVisibility.error ?? remove.error} />
      {uploads.length ? (
        <ul className="space-y-2" aria-label={t('files.uploads')}>
          {uploads.map((upload, index) => (
            <li key={index} className="rounded-md border p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate">{upload.name}</span>
                {upload.error ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setUploads((current) => current.filter((u) => u !== upload))}
                  >
                    {t('actions.close')}
                  </Button>
                ) : (
                  <span className="tabular-nums text-muted-foreground">
                    {Math.round(upload.progress * 100)}%
                  </span>
                )}
              </div>
              {upload.error ? (
                <ErrorAlert error={upload.error} className="mt-2" />
              ) : (
                <progress
                  className="mt-2 h-1.5 w-full"
                  value={upload.progress}
                  max={1}
                  aria-label={t('files.uploading', { name: upload.name })}
                />
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Input
          className="max-w-xs"
          placeholder={t('actions.search')}
          value={q}
          onChange={(event) => setQ(event.target.value)}
          aria-label={t('actions.search')}
        />
        <select
          className="h-9 rounded-md border bg-background px-2 text-sm"
          value={visibility}
          onChange={(event) => setVisibility(event.target.value as FileVisibility | '')}
          aria-label={t('files.visibility')}
        >
          <option value="">{t('files.any_visibility')}</option>
          {VISIBILITIES.map((value) => (
            <option key={value} value={value}>
              {t(`enums:file_visibility.${value}`)}
            </option>
          ))}
        </select>
      </div>
      {files.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('state.empty')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('files.name')}</TableHead>
              <TableHead>{t('files.type')}</TableHead>
              <TableHead>{t('files.size')}</TableHead>
              <TableHead>{t('files.visibility')}</TableHead>
              <TableHead>{t('files.uploaded')}</TableHead>
              <TableHead className="w-0" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((file) => (
              <TableRow key={file.id}>
                <TableCell className="max-w-xs truncate font-medium" title={file.originalName}>
                  {file.originalName}
                </TableCell>
                <TableCell className="text-muted-foreground">{file.mime}</TableCell>
                <TableCell className="tabular-nums">{formatters.bytes(file.size)}</TableCell>
                <TableCell>
                  <Badge variant={file.visibility === 'public' ? 'default' : 'secondary'}>
                    {t(`enums:file_visibility.${file.visibility}`)}
                  </Badge>
                </TableCell>
                <TableCell title={formatters.dateTime(file.createdAt)}>
                  {formatters.ago(file.createdAt)}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <Button
                    variant="ghost"
                    size="icon"
                    title={t('files.preview')}
                    aria-label={t('files.preview')}
                    onClick={() => setPreview(file)}
                  >
                    <Eye />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title={t('files.copy_url')}
                    aria-label={t('files.copy_url')}
                    onClick={() => void copyUrl(file)}
                  >
                    {copied === file.id ? <Check /> : <Copy />}
                  </Button>
                  {canWrite ? (
                    <>
                      <Button
                        variant="ghost"
                        size="icon"
                        title={t(
                          file.visibility === 'public' ? 'files.make_private' : 'files.make_public',
                        )}
                        aria-label={t(
                          file.visibility === 'public' ? 'files.make_private' : 'files.make_public',
                        )}
                        disabled={toggleVisibility.isPending}
                        onClick={() => toggleVisibility.mutate(file)}
                      >
                        {file.visibility === 'public' ? <Lock /> : <Globe />}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title={t('files.delete')}
                        aria-label={t('files.delete')}
                        disabled={remove.isPending}
                        onClick={() => void onDelete(file)}
                      >
                        <Trash2 />
                      </Button>
                    </>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {files.hasNextPage ? (
        <Button
          variant="outline"
          disabled={files.isFetchingNextPage}
          onClick={() => void files.fetchNextPage()}
        >
          {t('actions.load_more')}
        </Button>
      ) : null}
      {preview ? <PreviewDialog file={preview} onClose={() => setPreview(null)} /> : null}
      {dialog}
    </div>
  );
}

function UploadButton({ onFiles }: { onFiles: (files: FileList | null) => void }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        className="sr-only"
        data-testid="file-input"
        onChange={(event) => {
          onFiles(event.target.files);
          event.target.value = '';
        }}
      />
      <Button onClick={() => input.current?.click()}>
        <Upload />
        {t('files.upload')}
      </Button>
    </>
  );
}

function PreviewDialog({ file, onClose }: { file: FileRecord; onClose: () => void }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const url = useQuery(fileUrlQuery(file.id));
  const isImage = file.mime.startsWith('image/') && file.mime !== 'image/svg+xml';
  const isVideo = file.mime.startsWith('video/');
  const isAudio = file.mime.startsWith('audio/');
  useEffect(() => {
    if (url.data?.expiresAt) {
      const timeout = setTimeout(
        () => void url.refetch(),
        Math.max(1000, new Date(url.data.expiresAt).getTime() - Date.now() - 5000),
      );
      return () => clearTimeout(timeout);
    }
    return undefined;
  }, [url]);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="truncate">{file.originalName}</DialogTitle>
          <DialogDescription>
            {file.mime} · {formatters.bytes(file.size)} · {formatters.dateTime(file.createdAt)}
          </DialogDescription>
        </DialogHeader>
        <ErrorAlert error={url.error} />
        {url.isPending ? (
          <Skeleton className="h-64 w-full" />
        ) : url.data ? (
          isImage ? (
            <img
              src={url.data.url}
              alt={file.originalName}
              className="max-h-[70vh] w-full object-contain"
            />
          ) : isVideo ? (
            <video src={url.data.url} controls className="max-h-[70vh] w-full" />
          ) : isAudio ? (
            <audio src={url.data.url} controls className="w-full" />
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('files.no_preview')}{' '}
              <a className="underline" href={url.data.url} target="_blank" rel="noreferrer">
                {t('files.open')}
              </a>
            </p>
          )
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
