/** Mission documents of a round: PDFs, photos and videos (plan/16, wireframe "RoundSetup"). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useConfirm } from '@/components/confirm-dialog';
import { ErrorAlert, Field } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/session';
import { activeEntries, catalogQuery, labelOf } from '@/features/emr/api';
import { uploadFile } from '@/features/files/api';
import { useFormatters } from '@/lib/format';
import { cn } from '@/lib/utils';

import { documentsQuery, roundKeys, roundsApi, type Round, type RoundDocument } from './api.js';

export function DocumentsTab({ round }: { round: Round }) {
  const { t, i18n } = useTranslation('rounds');
  const { can } = useAuth();
  const formatters = useFormatters();
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const docs = useQuery(documentsQuery(round.id));
  const categories = useQuery(catalogQuery('document_category', round.organizationId));
  const [category, setCategory] = useState('');
  const [filter, setFilter] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const canManage = can('rounds.manage');
  const chosen = category || activeEntries(categories.data)[0]?.code || '';

  const refresh = () => queryClient.invalidateQueries({ queryKey: roundKeys.documents(round.id) });
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      for (const file of files) {
        const record = await uploadFile(file);
        await roundsApi.addDocument(round.id, {
          fileId: record.id,
          categoryCode: chosen,
          title: file.name,
        });
      }
    },
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => roundsApi.removeDocument(id),
    onSuccess: refresh,
  });

  const categoryName = (code: string) =>
    labelOf(categories.data?.find((entry) => entry.code === code)?.labels, i18n.language, code);
  const all = docs.data ?? [];
  const counts = new Map<string, number>();
  for (const doc of all) counts.set(doc.categoryCode, (counts.get(doc.categoryCode) ?? 0) + 1);
  const shown = filter ? all.filter((doc) => doc.categoryCode === filter) : all;

  const pick = (list: FileList | null) => {
    const files = Array.from(list ?? []);
    if (files.length > 0 && chosen) upload.mutate(files);
  };

  const chip = (active: boolean) =>
    cn(
      'min-h-11 rounded-full border px-3 text-sm',
      active
        ? 'border-primary bg-primary/10 text-primary'
        : 'text-muted-foreground hover:text-foreground',
    );

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t('documents.hint')}</p>
      <ErrorAlert error={docs.error ?? upload.error ?? remove.error ?? categories.error} />
      {canManage ? (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            pick(event.dataTransfer.files);
          }}
          className={cn(
            'flex flex-wrap items-end gap-3 rounded-lg border-2 border-dashed p-4',
            dragging && 'border-primary bg-primary/5',
          )}
        >
          <Field label={t('documents.category')} className="w-56">
            {(props) => (
              <Select
                {...props}
                className="min-h-11"
                value={chosen}
                onChange={(event) => setCategory(event.target.value)}
              >
                {activeEntries(categories.data).map((entry) => (
                  <option key={entry.code} value={entry.code}>
                    {labelOf(entry.labels, i18n.language, entry.code)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            accept="application/pdf,image/*,video/*"
            onChange={(event) => {
              pick(event.target.files);
              event.target.value = '';
            }}
          />
          <Button
            className="min-h-11"
            disabled={upload.isPending || !chosen}
            onClick={() => input.current?.click()}
          >
            {upload.isPending ? t('documents.uploading') : t('documents.upload')}
          </Button>
          <p className="text-xs text-muted-foreground">{t('documents.drop')}</p>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={chip(filter === null)}
          aria-pressed={filter === null}
          onClick={() => setFilter(null)}
        >
          {t('documents.all')} · {all.length}
        </button>
        {[...counts.entries()].map(([code, count]) => (
          <button
            key={code}
            type="button"
            className={chip(filter === code)}
            aria-pressed={filter === code}
            onClick={() => setFilter(code)}
          >
            {categoryName(code)} · {count}
          </button>
        ))}
      </div>
      {docs.isPending ? <Skeleton className="h-24 w-full" /> : null}
      {docs.isSuccess && shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('documents.empty')}</p>
      ) : null}
      <ul className="divide-y rounded-md border">
        {shown.map((doc: RoundDocument) => (
          <li key={doc.id} className="flex items-center gap-3 px-3 py-2">
            <span className="w-14 shrink-0 rounded bg-muted px-2 py-0.5 text-center font-mono text-xs uppercase">
              {t(`documents.kinds.${doc.kind}`)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{doc.title}</p>
              <p className="truncate text-xs text-muted-foreground">
                {categoryName(doc.categoryCode)} · {formatters.bytes(doc.size)}
                {doc.uploadedByName ? ` · ${doc.uploadedByName}` : ''} ·{' '}
                {formatters.date(doc.createdAt)}
              </p>
            </div>
            {doc.url ? (
              <Button asChild variant="outline" className="min-h-11">
                <a href={doc.url} target="_blank" rel="noopener noreferrer">
                  {t('documents.open')}
                </a>
              </Button>
            ) : null}
            {canManage ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('documents.delete_named', { name: doc.title })}
                onClick={async () => {
                  if (
                    await confirm({ title: t('documents.delete_title'), description: doc.title })
                  ) {
                    remove.mutate(doc.id);
                  }
                }}
              >
                <X />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {dialog}
    </div>
  );
}
