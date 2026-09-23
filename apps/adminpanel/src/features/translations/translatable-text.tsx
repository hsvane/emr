/**
 * `<TranslatableText>` (spec §15.4, §16.2): renders the best text of a translatable field for the
 * viewer's locale — reviewed translation, then machine translation, then the original — always
 * labelled with where it comes from, with *view original*, *translate now* and *edit
 * translation*. The original is never edited here: forms save the original only.
 *
 * When the tenant has translation off (or no provider), it renders the original and nothing else.
 */
import { useMutation } from '@tanstack/react-query';
import { Languages, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorAlert } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { useAuth } from '@/features/auth/session';
import { cn } from '@/lib/utils';

import {
  translationsApi,
  type TranslatableRef,
  type TranslatableValue,
  type Translation,
} from './api.js';
import { asTranslatable, baseLanguage, pickDisplayed } from './display.js';

export function TranslatableText({
  value,
  locale,
  entity,
  onChanged,
  className,
}: {
  /** The field as returned by the API: plain string or `{ text, locale, translations }`. */
  value: string | TranslatableValue | null | undefined;
  /** Source locale when `value` is a plain string (e.g. `bodyLocale`). */
  locale?: string | null | undefined;
  entity: TranslatableRef;
  /** Called after a translation was created or edited, to refetch the owning query. */
  onChanged?: () => void;
  className?: string;
}) {
  const { t, i18n } = useTranslation('translations');
  const { me, can } = useAuth();
  const feature = me.features.translation;
  const viewerLocale = baseLanguage(i18n.language);
  const [showOriginal, setShowOriginal] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  // The row the last action returned, shown until the owning query refetches.
  const [local, setLocal] = useState<Translation | null>(null);

  const translate = useMutation({
    mutationFn: () => translationsApi.request(entity, viewerLocale),
    onSuccess: (row) => {
      setLocal(row);
      onChanged?.();
    },
  });
  const review = useMutation({
    mutationFn: (text: string) => translationsApi.review(entity, viewerLocale, text),
    onSuccess: (row) => {
      setLocal(row);
      setEditing(false);
      onChanged?.();
    },
  });

  const original = asTranslatable(value, locale);
  if (!original) return null;
  if (!feature.enabled) {
    return (
      <p className={cn('whitespace-pre-wrap break-words text-sm', className)}>{original.text}</p>
    );
  }

  const merged: TranslatableValue = local
    ? {
        ...original,
        translations: {
          ...original.translations,
          [local.targetLocale]: {
            text: local.text,
            status: local.status,
            stale: local.stale,
            provider: local.provider,
            updatedAt: local.updatedAt,
          },
        },
      }
    : original;
  const displayed = pickDisplayed(merged, viewerLocale);
  const foreign = baseLanguage(original.locale) !== viewerLocale && original.locale !== null;
  const shown = showOriginal
    ? { text: original.text, origin: 'original' as const, stale: false, locale: original.locale }
    : displayed;
  const canTranslate =
    foreign &&
    (displayed.origin === 'original' || (displayed.origin === 'machine' && displayed.stale));
  const canEdit = can('translations.review') && foreign;

  return (
    <div className={cn('space-y-1', className)}>
      {editing ? (
        <div className="space-y-2">
          <p className="rounded border bg-muted/40 p-2 text-xs text-muted-foreground whitespace-pre-wrap">
            {original.text}
          </p>
          <Textarea
            aria-label={t('edit_label', { locale: viewerLocale })}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={3}
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => review.mutate(draft)}
              disabled={review.isPending || draft.trim() === ''}
            >
              {t('save')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              {t('cancel')}
            </Button>
          </div>
          <ErrorAlert error={review.error} />
        </div>
      ) : (
        <p className="whitespace-pre-wrap break-words text-sm">{shown.text}</p>
      )}
      <div className="flex flex-wrap items-center gap-1 text-xs">
        <Badge variant={shown.origin === 'original' ? 'outline' : 'secondary'} className="gap-1">
          <Languages className="h-3 w-3" aria-hidden />
          {t(`badge.${shown.origin}`)}
          {shown.locale ? ` · ${shown.locale}` : ''}
        </Badge>
        {shown.stale ? <Badge variant="destructive">{t('badge.stale')}</Badge> : null}
        {displayed.origin !== 'original' ? (
          <Button
            size="sm"
            variant="link"
            className="h-auto p-0 text-xs"
            onClick={() => setShowOriginal(!showOriginal)}
          >
            {showOriginal ? t('view_translation') : t('view_original')}
          </Button>
        ) : null}
        {canTranslate && !showOriginal ? (
          <Button
            size="sm"
            variant="link"
            className="h-auto p-0 text-xs"
            onClick={() => translate.mutate()}
            disabled={translate.isPending}
          >
            {translate.isPending ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
            {t('translate_now')}
          </Button>
        ) : null}
        {canEdit && !editing ? (
          <Button
            size="sm"
            variant="link"
            className="h-auto p-0 text-xs"
            onClick={() => {
              setDraft(displayed.origin === 'original' ? '' : displayed.text);
              setEditing(true);
            }}
          >
            {t('edit_translation')}
          </Button>
        ) : null}
      </div>
      <ErrorAlert error={translate.error} />
    </div>
  );
}
