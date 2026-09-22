/**
 * AI › Interactions (spec §11.7): every provider call the tenant made, with its tokens, latency,
 * status and the feedback that feeds the lessons. What the list contains is decided by the API —
 * `ai.manage` sees the whole tenant, everyone else only its own rows — so there is no owner filter
 * here to get wrong.
 */
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Eye } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AiFeedbackBody } from '@mjolnir/schemas';

import { ErrorAlert } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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

import {
  AI_INTERACTION_KINDS,
  AI_INTERACTION_STATUSES,
  aiApi,
  aiKeys,
  interactionsQuery,
  type AiInteraction,
  type AiInteractionKind,
  type AiInteractionStatus,
  type AiRating,
  type InteractionFilters,
} from './api.js';
import { FeedbackForm } from './feedback-form.js';

const STATUS_VARIANT: Record<
  AiInteractionStatus,
  'default' | 'secondary' | 'destructive' | 'outline'
> = {
  succeeded: 'default',
  failed: 'destructive',
  timeout: 'destructive',
  cancelled: 'secondary',
};

const SELECT_CLASS = 'h-9 rounded-md border bg-background px-2 text-sm';

export function InteractionsTab() {
  const { t } = useTranslation('ai');
  const [filters, setFilters] = useState<InteractionFilters>({});
  const [details, setDetails] = useState<AiInteraction | null>(null);
  const interactions = useInfiniteQuery(interactionsQuery(filters));
  const rows = interactions.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs text-muted-foreground">
          {t('interactions.filter_kind')}
          <select
            className={SELECT_CLASS}
            value={filters.kind ?? ''}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                kind: event.target.value ? (event.target.value as AiInteractionKind) : undefined,
              }))
            }
          >
            <option value="">—</option>
            {AI_INTERACTION_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {t(`enums:ai_interaction_kind.${kind}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          {t('interactions.filter_status')}
          <select
            className={SELECT_CLASS}
            value={filters.status ?? ''}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                status: event.target.value
                  ? (event.target.value as AiInteractionStatus)
                  : undefined,
              }))
            }
          >
            <option value="">—</option>
            {AI_INTERACTION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(`enums:ai_interaction_status.${status}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          {t('interactions.filter_rating')}
          <select
            className={SELECT_CLASS}
            value={filters.rating ?? ''}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                rating: event.target.value ? (event.target.value as AiRating) : undefined,
              }))
            }
          >
            <option value="">—</option>
            <option value="up">{t('enums:ai_rating.up')}</option>
            <option value="down">{t('enums:ai_rating.down')}</option>
          </select>
        </label>
      </div>
      <ErrorAlert error={interactions.error} />
      {interactions.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('interactions.empty')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('interactions.kind')}</TableHead>
              <TableHead>{t('interactions.model')}</TableHead>
              <TableHead>{t('interactions.status')}</TableHead>
              <TableHead>{t('interactions.tokens')}</TableHead>
              <TableHead>{t('interactions.duration')}</TableHead>
              <TableHead>{t('interactions.rating')}</TableHead>
              <TableHead>{t('interactions.created_at')}</TableHead>
              <TableHead className="text-right" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((interaction) => (
              <InteractionRow
                key={interaction.id}
                interaction={interaction}
                onDetails={() => setDetails(interaction)}
              />
            ))}
          </TableBody>
        </Table>
      )}
      {interactions.hasNextPage ? (
        <Button
          variant="outline"
          size="sm"
          disabled={interactions.isFetchingNextPage}
          onClick={() => void interactions.fetchNextPage()}
        >
          {t('common:actions.load_more')}
        </Button>
      ) : null}
      {details ? (
        <InteractionDialog interaction={details} onClose={() => setDetails(null)} />
      ) : null}
    </div>
  );
}

function InteractionRow({
  interaction,
  onDetails,
}: {
  interaction: AiInteraction;
  onDetails: () => void;
}) {
  const { t } = useTranslation('ai');
  const formatters = useFormatters();
  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{t(`enums:ai_interaction_kind.${interaction.kind}`)}</div>
        <div className="text-xs text-muted-foreground">{interaction.taskKey ?? '—'}</div>
      </TableCell>
      <TableCell>
        <div>{interaction.model || '—'}</div>
        <div className="text-xs text-muted-foreground">{interaction.provider}</div>
      </TableCell>
      <TableCell>
        <Badge variant={STATUS_VARIANT[interaction.status]}>
          {t(`enums:ai_interaction_status.${interaction.status}`)}
        </Badge>
      </TableCell>
      <TableCell className="tabular-nums">
        {formatters.number(interaction.inputTokens)} / {formatters.number(interaction.outputTokens)}
      </TableCell>
      <TableCell className="tabular-nums">
        {t('interactions.ms', { ms: interaction.durationMs })}
      </TableCell>
      <TableCell>
        {interaction.rating ? (
          <Badge variant={interaction.rating === 'up' ? 'default' : 'destructive'}>
            {t(`enums:ai_rating.${interaction.rating}`)}
          </Badge>
        ) : (
          '—'
        )}
      </TableCell>
      <TableCell title={formatters.dateTime(interaction.createdAt)}>
        {formatters.ago(interaction.createdAt)}
      </TableCell>
      <TableCell className="text-right">
        <Button variant="ghost" size="sm" onClick={onDetails} title={t('interactions.details')}>
          <Eye />
          <span className="sr-only">{t('interactions.details')}</span>
        </Button>
      </TableCell>
    </TableRow>
  );
}

function InteractionDialog({
  interaction,
  onClose,
}: {
  interaction: AiInteraction;
  onClose: () => void;
}) {
  const { t } = useTranslation('ai');
  const formatters = useFormatters();
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState(interaction);

  const feedback = useMutation({
    mutationFn: (body: AiFeedbackBody) => aiApi.feedback(current.id, body),
    onSuccess: (updated) => {
      setCurrent(updated);
      void queryClient.invalidateQueries({ queryKey: aiKeys.all });
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t(`enums:ai_interaction_kind.${current.kind}`)}</DialogTitle>
          <DialogDescription>
            {`${current.provider} · ${current.model || '—'} · ${formatters.dateTime(current.createdAt)}`}
          </DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[60vh] gap-3 overflow-auto">
          <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
            <span>
              {t('interactions.tokens')}: {formatters.number(current.inputTokens)} /{' '}
              {formatters.number(current.outputTokens)}
            </span>
            <span>{t('interactions.ms', { ms: current.durationMs })}</span>
            {current.taskId ? <span>{`task ${current.taskId}`}</span> : null}
            {current.conversationId ? <span>{`conv ${current.conversationId}`}</span> : null}
          </div>
          {current.errorCode ? (
            <p className="text-sm text-destructive">
              {`${current.errorCode}${current.error ? ` · ${current.error}` : ''}`}
            </p>
          ) : null}
          <Payload label={t('interactions.request')} value={current.request} />
          <Payload label={t('interactions.response')} value={current.response} />
          <ErrorAlert error={feedback.error} />
          <FeedbackForm
            rating={current.rating}
            correction={current.correction}
            comment={current.comment}
            busy={feedback.isPending}
            onSubmit={(body) => feedback.mutate(body)}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** `ai.store_payloads` may have stripped or redacted the body; `null` is a normal answer here. */
function Payload({ label, value }: { label: string; value: unknown }) {
  const { t } = useTranslation('ai');
  return (
    <div className="grid gap-1">
      <span className="text-xs font-medium">{label}</span>
      {value === null || value === undefined ? (
        <span className="text-xs text-muted-foreground">{t('interactions.not_stored')}</span>
      ) : (
        <pre className="max-h-40 overflow-auto rounded bg-muted p-2 text-xs">
          {JSON.stringify(value, null, 2)}
        </pre>
      )}
    </div>
  );
}
