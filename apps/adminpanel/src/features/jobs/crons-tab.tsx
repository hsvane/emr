/**
 * System crons (spec §12.6): the effective schedule of every cron, the tenant override dialog
 * with a live preview of the next runs, "reset to default", "run now" and the run history.
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Play, RotateCcw, Settings2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { CronOverrideBody } from '@mjolnir/schemas';

import { ErrorAlert, Field, SubmitButton } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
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
import { typeboxResolver } from '@/lib/forms';
import { useDebounced } from '@/lib/use-debounced';

import {
  type CronRun,
  type CronSummary,
  cronRunsQuery,
  cronsQuery,
  jobsApi,
  jobsKeys,
} from './api.js';
import { useAuth } from '../auth/session.js';

const RUN_VARIANT: Record<CronRun['status'], 'default' | 'secondary' | 'destructive' | 'outline'> =
  {
    queued: 'secondary',
    running: 'outline',
    succeeded: 'default',
    failed: 'destructive',
  };

export function CronsTab({ poll }: { poll: number | false }) {
  const { t } = useTranslation('jobs');
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const crons = useQuery({ ...cronsQuery(), refetchInterval: poll });
  const [editing, setEditing] = useState<CronSummary | null>(null);
  const [history, setHistory] = useState<CronSummary | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const manage = can('jobs.manage');

  const invalidate = () => queryClient.invalidateQueries({ queryKey: jobsKeys.crons });
  const run = useMutation({
    mutationFn: (key: string) => jobsApi.runCron(key),
    onSuccess: () => {
      setNotice(t('cron.run_queued'));
      void invalidate();
    },
  });
  const reset = useMutation({
    mutationFn: (key: string) => jobsApi.clearCronOverride(key),
    onSuccess: () => {
      setNotice(t('cron.override_cleared'));
      void invalidate();
    },
  });

  const rows = crons.data ?? [];
  return (
    <div className="space-y-4">
      <ErrorAlert error={crons.error ?? run.error ?? reset.error} />
      {notice ? (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}
      {crons.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('cron.empty')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('cron.key')}</TableHead>
              <TableHead>{t('cron.schedule')}</TableHead>
              <TableHead>{t('cron.source')}</TableHead>
              <TableHead>{t('cron.next_run')}</TableHead>
              <TableHead>{t('cron.last_run')}</TableHead>
              <TableHead className="text-right" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((cron) => (
              <CronRow
                key={cron.key}
                cron={cron}
                manage={manage}
                busy={run.isPending || reset.isPending}
                onEdit={() => setEditing(cron)}
                onReset={() => reset.mutate(cron.key)}
                onRun={() => run.mutate(cron.key)}
                onHistory={() => setHistory(cron)}
              />
            ))}
          </TableBody>
        </Table>
      )}
      {editing ? (
        <CronOverrideDialog
          cron={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setNotice(t('cron.override_saved'));
            void invalidate();
          }}
        />
      ) : null}
      {history ? <CronRunsDialog cron={history} onClose={() => setHistory(null)} /> : null}
    </div>
  );
}

function CronRow({
  cron,
  manage,
  busy,
  onEdit,
  onReset,
  onRun,
  onHistory,
}: {
  cron: CronSummary;
  manage: boolean;
  busy: boolean;
  onEdit: () => void;
  onReset: () => void;
  onRun: () => void;
  onHistory: () => void;
}) {
  const { t } = useTranslation('jobs');
  const formatters = useFormatters();
  const adjustable = manage && cron.configurable && cron.tenantAdjustable && !cron.orphaned;
  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{cron.key}</div>
        <div className="max-w-md text-xs text-muted-foreground">
          {t(`crons.${cron.key}.description`, { defaultValue: '' })}
        </div>
        {cron.orphaned ? (
          <Badge variant="destructive" className="mt-1">
            {t('cron.orphaned')}
          </Badge>
        ) : null}
      </TableCell>
      <TableCell>
        {cron.enabled ? (
          <code className="text-sm">{cron.schedule}</code>
        ) : (
          <Badge variant="secondary">{t('cron.disabled')}</Badge>
        )}
        <div className="text-xs text-muted-foreground">{cron.timezone}</div>
      </TableCell>
      <TableCell>
        <Badge variant={cron.source === 'code' ? 'outline' : 'secondary'}>
          {t(`enums:cron_source.${cron.source}`)}
        </Badge>
      </TableCell>
      <TableCell title={formatters.dateTime(cron.nextRunAt)}>
        {cron.nextRunAt ? formatters.ago(cron.nextRunAt) : '—'}
      </TableCell>
      <TableCell title={formatters.dateTime(cron.lastRunAt)}>
        {cron.lastRunAt ? formatters.ago(cron.lastRunAt) : '—'}
        {cron.lastStatus ? (
          <Badge variant={RUN_VARIANT[cron.lastStatus]} className="ml-2">
            {t(`enums:cron_run_status.${cron.lastStatus}`)}
          </Badge>
        ) : null}
      </TableCell>
      <TableCell className="text-right">
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={onHistory} title={t('cron.runs')}>
            <History />
            <span className="sr-only">{t('cron.runs')}</span>
          </Button>
          {manage && !cron.orphaned ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={!adjustable}
              onClick={onEdit}
              title={adjustable ? t('cron.override') : t('cron.not_adjustable')}
            >
              <Settings2 />
              <span className="sr-only">{t('cron.override')}</span>
            </Button>
          ) : null}
          {adjustable && cron.override ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={onReset}
              title={t('cron.reset')}
            >
              <RotateCcw />
              <span className="sr-only">{t('cron.reset')}</span>
            </Button>
          ) : null}
          {manage && !cron.orphaned ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={onRun}
              title={t('cron.run_now')}
            >
              <Play />
              <span className="sr-only">{t('cron.run_now')}</span>
            </Button>
          ) : null}
        </div>
      </TableCell>
    </TableRow>
  );
}

/** Live preview of a cron expression: validated by the API, which knows the tenant's rules. */
export function CronPreviewList({
  schedule,
  timezone,
}: {
  schedule: string;
  timezone?: string | undefined;
}) {
  const { t } = useTranslation('jobs');
  const formatters = useFormatters();
  const debounced = useDebounced(schedule.trim());
  const preview = useQuery({
    queryKey: ['jobs', 'crons', 'preview', debounced, timezone ?? ''],
    queryFn: () => jobsApi.previewCron(debounced, timezone),
    enabled: debounced.length > 0,
    staleTime: 60_000,
  });
  if (!debounced) return null;
  if (preview.isPending) return <Skeleton className="h-16 w-full" />;
  if (preview.error) return <ErrorAlert error={preview.error} />;
  if (!preview.data?.valid) {
    return (
      <p className="text-xs text-destructive">{preview.data?.error ?? t('cron.preview_invalid')}</p>
    );
  }
  return (
    <div className="text-xs text-muted-foreground">
      <p className="font-medium">{t('cron.preview')}</p>
      <ul className="list-disc pl-4">
        {preview.data.next.map((at) => (
          <li key={at}>{formatters.dateTime(at)}</li>
        ))}
      </ul>
    </div>
  );
}

function CronOverrideDialog({
  cron,
  onClose,
  onSaved,
}: {
  cron: CronSummary;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('jobs');
  const form = useForm<CronOverrideBody>({
    defaultValues: {
      enabled: cron.override?.enabled ?? true,
      schedule: cron.override?.schedule ?? cron.defaults.schedule,
      timezone: cron.override?.timezone ?? cron.timezone,
    },
    resolver: typeboxResolver(CronOverrideBody),
  });
  const schedule = form.watch('schedule');
  const timezone = form.watch('timezone');
  const enabled = form.watch('enabled');
  const save = useMutation({
    mutationFn: (body: CronOverrideBody) => jobsApi.setCronOverride(cron.key, body),
    onSuccess: onSaved,
  });
  // The panel does not know the platform layer; the API validates the minimum interval.
  useEffect(() => {
    if (!enabled) form.clearErrors('schedule');
  }, [enabled, form]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form
          onSubmit={form.handleSubmit((values) =>
            save.mutate({
              enabled: values.enabled,
              schedule: values.schedule.trim(),
              ...(values.timezone?.trim() ? { timezone: values.timezone.trim() } : {}),
            }),
          )}
        >
          <DialogHeader>
            <DialogTitle>{t('cron.edit_title', { key: cron.key })}</DialogTitle>
            <DialogDescription>
              {t('cron.default_schedule', {
                schedule: cron.defaults.schedule,
                timezone: cron.defaults.timezone,
              })}
              {cron.minIntervalMinutes
                ? ` ${t('cron.min_interval', { minutes: cron.minIntervalMinutes })}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <ErrorAlert error={save.error} />
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={enabled}
                onCheckedChange={(value) => form.setValue('enabled', value === true)}
              />
              {t('cron.enabled')}
            </label>
            <Field
              label={t('cron.expression')}
              hint={t('cron.expression_help')}
              error={form.formState.errors.schedule?.message}
            >
              {(props) => <Input {...props} {...form.register('schedule')} disabled={!enabled} />}
            </Field>
            <Field label={t('cron.timezone')} error={form.formState.errors.timezone?.message}>
              {(props) => <Input {...props} {...form.register('timezone')} disabled={!enabled} />}
            </Field>
            {enabled ? <CronPreviewList schedule={schedule} timezone={timezone} /> : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:actions.cancel')}
            </Button>
            <SubmitButton busy={save.isPending}>{t('common:actions.save')}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CronRunsDialog({ cron, onClose }: { cron: CronSummary; onClose: () => void }) {
  const { t } = useTranslation('jobs');
  const formatters = useFormatters();
  const runs = useInfiniteQuery(cronRunsQuery(cron.key));
  const rows = runs.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('cron.runs_title', { key: cron.key })}</DialogTitle>
        </DialogHeader>
        <ErrorAlert error={runs.error} />
        {runs.isPending ? (
          <Skeleton className="h-32 w-full" />
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('cron.runs_empty')}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('cron.run.scheduled_for')}</TableHead>
                <TableHead>{t('cron.run.origin')}</TableHead>
                <TableHead>{t('task.status')}</TableHead>
                <TableHead>{t('cron.run.started')}</TableHead>
                <TableHead>{t('cron.run.finished')}</TableHead>
                <TableHead>{t('cron.run.attempt')}</TableHead>
                <TableHead>{t('cron.run.worker')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((run) => (
                <TableRow key={run.id}>
                  <TableCell>{formatters.dateTime(run.scheduledFor)}</TableCell>
                  <TableCell>{t(`enums:task_origin.${run.origin}`)}</TableCell>
                  <TableCell>
                    <Badge variant={RUN_VARIANT[run.status]}>
                      {t(`enums:cron_run_status.${run.status}`)}
                    </Badge>
                    {run.error ? (
                      <span
                        className="block max-w-xs truncate text-xs text-destructive"
                        title={`${t('cron.run.error')}: ${run.error}`}
                      >
                        {run.error}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell>{formatters.dateTime(run.startedAt) || '—'}</TableCell>
                  <TableCell>{formatters.dateTime(run.finishedAt) || '—'}</TableCell>
                  <TableCell>{run.attempt}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {run.workerId ?? '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {runs.hasNextPage ? (
          <Button
            variant="outline"
            disabled={runs.isFetchingNextPage}
            onClick={() => void runs.fetchNextPage()}
          >
            {t('common:actions.load_more')}
          </Button>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common:actions.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
