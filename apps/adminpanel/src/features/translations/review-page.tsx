/**
 * Translations review queue (spec §15.4, §16.2): machine and stale translations next to the
 * current original, side by side, for a reviewer (`translations.review`) to correct. A saved
 * review becomes `reviewed` and is never overwritten automatically again.
 */
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorAlert, PageHeader } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { env } from '@/lib/env';
import { useFormatters } from '@/lib/format';

import {
  reviewQueueQuery,
  translationKeys,
  translationsApi,
  type ReviewFilter,
  type ReviewQueueItem,
} from './api.js';

const FILTERS: ReviewFilter[] = ['machine', 'stale', 'reviewed'];

export function TranslationsReviewPage() {
  const { t } = useTranslation('translations');
  const [status, setStatus] = useState<ReviewFilter>('machine');
  const [targetLocale, setTargetLocale] = useState('');
  const queue = useInfiniteQuery(
    reviewQueueQuery({ status, ...(targetLocale ? { targetLocale } : {}) }),
  );
  const items = queue.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader title={t('review.title')} description={t('review.description')} />
      <div className="flex flex-wrap items-end gap-4">
        <div className="grid gap-1">
          <Label htmlFor="review-status">{t('review.status')}</Label>
          <Select
            id="review-status"
            value={status}
            onChange={(event) => setStatus(event.target.value as ReviewFilter)}
          >
            {FILTERS.map((filter) => (
              <option key={filter} value={filter}>
                {t(`badge.${filter}`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="review-locale">{t('review.target_locale')}</Label>
          <Select
            id="review-locale"
            value={targetLocale}
            onChange={(event) => setTargetLocale(event.target.value)}
          >
            <option value="">{t('review.any_locale')}</option>
            {env.locales.supported.map((locale) => (
              <option key={locale} value={locale}>
                {locale}
              </option>
            ))}
          </Select>
        </div>
      </div>
      {queue.isPending ? <Skeleton className="h-40 w-full" /> : null}
      {queue.isError ? <ErrorAlert error={queue.error} /> : null}
      {queue.data && items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('review.empty')}</p>
      ) : null}
      <div className="grid gap-4">
        {items.map((item) => (
          <ReviewCard
            key={`${item.translation.entityType}:${item.translation.entityId}:${item.translation.field}:${item.translation.targetLocale}`}
            item={item}
          />
        ))}
      </div>
      {queue.hasNextPage ? (
        <Button
          variant="outline"
          onClick={() => void queue.fetchNextPage()}
          disabled={queue.isFetchingNextPage}
        >
          {t('review.more')}
        </Button>
      ) : null}
    </div>
  );
}

function ReviewCard({ item }: { item: ReviewQueueItem }) {
  const { t } = useTranslation('translations');
  const formatters = useFormatters();
  const queryClient = useQueryClient();
  const { translation, original } = item;
  const [draft, setDraft] = useState(translation.text);
  const save = useMutation({
    mutationFn: () =>
      translationsApi.review(
        {
          entityType: translation.entityType,
          entityId: translation.entityId,
          field: translation.field,
        },
        translation.targetLocale,
        draft,
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: translationKeys.all }),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {t(`entity.${translation.entityType}`, { defaultValue: translation.entityType })}
          <span className="text-sm font-normal text-muted-foreground">
            {translation.sourceLocale} → {translation.targetLocale}
          </span>
          <Badge variant={translation.status === 'reviewed' ? 'default' : 'secondary'}>
            {t(`badge.${translation.status}`)}
          </Badge>
          {translation.stale ? <Badge variant="destructive">{t('badge.stale')}</Badge> : null}
          <span className="text-xs font-normal text-muted-foreground">
            {formatters.dateTime(translation.updatedAt)}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">
        <div className="grid gap-1">
          <Label>{t('review.original')}</Label>
          <p className="min-h-20 whitespace-pre-wrap break-words rounded border bg-muted/40 p-2 text-sm">
            {original ? original.text : t('review.original_missing')}
          </p>
        </div>
        <div className="grid gap-1">
          <Label htmlFor={`draft-${translation.entityId}-${translation.targetLocale}`}>
            {t('review.translation')}
          </Label>
          <Textarea
            id={`draft-${translation.entityId}-${translation.targetLocale}`}
            value={draft}
            rows={4}
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={() => save.mutate()}
              disabled={save.isPending || draft.trim() === '' || !original}
            >
              {t('review.approve')}
            </Button>
            {save.isSuccess ? (
              <span className="text-xs text-muted-foreground">{t('review.saved')}</span>
            ) : null}
          </div>
          <ErrorAlert error={save.error} />
        </div>
      </CardContent>
    </Card>
  );
}
