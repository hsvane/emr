/**
 * Queue overview (spec §12.5): backend in use, per-queue counters and the dead letters of this
 * tenant. Read-only for tenants; retry and discard live in the platform panel.
 */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { ErrorAlert } from '@/components/form';
import { Badge } from '@/components/ui/badge';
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

import { overviewQuery } from './api.js';

export function QueuesTab({ poll }: { poll: number | false }) {
  const { t } = useTranslation('jobs');
  const formatters = useFormatters();
  const overview = useQuery({ ...overviewQuery(), refetchInterval: poll });

  if (overview.isPending) return <Skeleton className="h-40 w-full" />;
  if (overview.error) return <ErrorAlert error={overview.error} />;
  const data = overview.data;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">{t('queues.backend')}</span>
        <Badge variant="outline">{t(`enums:job_backend.${data.backend}`)}</Badge>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('queues.queue')}</TableHead>
            <TableHead className="text-right">{t('queues.queued')}</TableHead>
            <TableHead className="text-right">{t('queues.active')}</TableHead>
            <TableHead className="text-right">{t('queues.failed')}</TableHead>
            <TableHead className="text-right">{t('queues.scheduled')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.queues.map((queue) => (
            <TableRow key={queue.queue}>
              <TableCell className="font-medium">{queue.queue}</TableCell>
              <TableCell className="text-right">{formatters.number(queue.queued)}</TableCell>
              <TableCell className="text-right">{formatters.number(queue.active)}</TableCell>
              <TableCell className="text-right">{formatters.number(queue.failed)}</TableCell>
              <TableCell className="text-right">{formatters.number(queue.scheduled)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <section className="space-y-2">
        <h3 className="text-sm font-medium">{t('queues.dead_letters')}</h3>
        {data.deadLetters.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('queues.dead_letters_empty')}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('queues.job')}</TableHead>
                <TableHead>{t('queues.queue')}</TableHead>
                <TableHead>{t('queues.attempts')}</TableHead>
                <TableHead>{t('queues.failed_at')}</TableHead>
                <TableHead>{t('queues.error')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.deadLetters.map((letter) => (
                <TableRow key={letter.id}>
                  <TableCell>
                    <div className="font-medium">{letter.name}</div>
                    <details className="text-xs text-muted-foreground">
                      <summary className="cursor-pointer">{t('queues.payload')}</summary>
                      <pre className="max-h-40 overflow-auto rounded bg-muted p-2">
                        {JSON.stringify(letter.payload, null, 2)}
                      </pre>
                    </details>
                  </TableCell>
                  <TableCell>{letter.queue}</TableCell>
                  <TableCell>
                    {letter.attempts}/{letter.maxAttempts}
                  </TableCell>
                  <TableCell title={formatters.dateTime(letter.failedAt)}>
                    {formatters.ago(letter.failedAt)}
                  </TableCell>
                  <TableCell className="max-w-md truncate" title={letter.error ?? ''}>
                    {letter.error ?? '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
