/**
 * Platform jobs (spec §12.5, §12.6): the platform layer of every cron (schedule, enabled, run
 * now on one tenant or fanned out to all of them) and the queues with the dead letters of every
 * tenant, which only the platform can retry or discard.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, Settings2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { CronOverrideBody, type CronSummary } from '@mjolnir/schemas';

import { useConfirm } from '@/components/confirm-dialog';
import { ErrorAlert, Field, PageHeader, SubmitButton } from '@/components/form';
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
import { Input, Select } from '@/components/ui/input';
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
import { cn } from '@/lib/utils';

import {
  platformApi,
  platformCronsQuery,
  platformJobsQuery,
  platformKeys,
  tenantsQuery,
} from './api.js';
import { CronPreviewList } from '../jobs/crons-tab.js';
import { POLL_MS } from '../jobs/jobs-page.js';

const TABS = ['crons', 'queues'] as const;
type Tab = (typeof TABS)[number];

export function PlatformJobsPage() {
  const { t } = useTranslation('platform');
  const [tab, setTab] = useState<Tab>('crons');
  return (
    <div className="space-y-6">
      <PageHeader title={t('jobs.title')} description={t('jobs.description')} />
      <div role="tablist" className="flex flex-wrap gap-1 border-b">
        {TABS.map((name) => (
          <button
            key={name}
            role="tab"
            type="button"
            aria-selected={tab === name}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm',
              tab === name
                ? 'border-primary font-medium text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
            onClick={() => setTab(name)}
          >
            {t(`jobs.tabs.${name}`)}
          </button>
        ))}
      </div>
      {tab === 'crons' ? <PlatformCronsTab /> : <PlatformQueuesTab />}
    </div>
  );
}

function PlatformCronsTab() {
  const { t } = useTranslation('platform');
  const formatters = useFormatters();
  const queryClient = useQueryClient();
  const crons = useQuery({ ...platformCronsQuery(), refetchInterval: POLL_MS });
  const [editing, setEditing] = useState<CronSummary | null>(null);
  const [running, setRunning] = useState<CronSummary | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: platformKeys.crons });

  const rows = crons.data ?? [];
  return (
    <div className="space-y-4">
      <ErrorAlert error={crons.error} />
      {notice ? (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}
      {crons.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('jobs.cron')}</TableHead>
              <TableHead>{t('jobs.scope')}</TableHead>
              <TableHead>{t('jobs.schedule')}</TableHead>
              <TableHead>{t('jobs.source')}</TableHead>
              <TableHead>{t('jobs.last_run')}</TableHead>
              <TableHead className="text-right" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((cron) => (
              <TableRow key={cron.key}>
                <TableCell>
                  <div className="font-medium">{cron.key}</div>
                  <div className="max-w-md text-xs text-muted-foreground">
                    {t(`jobs:crons.${cron.key}.description`, { defaultValue: '' })}
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant="outline">{t(`enums:cron_scope.${cron.scope}`)}</Badge>
                </TableCell>
                <TableCell>
                  {cron.enabled ? (
                    <code className="text-sm">{cron.schedule}</code>
                  ) : (
                    <Badge variant="secondary">{t('jobs:cron.disabled')}</Badge>
                  )}
                  <div className="text-xs text-muted-foreground">{cron.timezone}</div>
                </TableCell>
                <TableCell>
                  <Badge variant={cron.source === 'code' ? 'outline' : 'secondary'}>
                    {t(`enums:cron_source.${cron.source}`)}
                  </Badge>
                </TableCell>
                <TableCell title={formatters.dateTime(cron.lastRunAt)}>
                  {cron.lastRunAt ? formatters.ago(cron.lastRunAt) : '—'}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={!cron.configurable || cron.orphaned}
                      onClick={() => setEditing(cron)}
                      title={t('jobs.edit')}
                    >
                      <Settings2 />
                      <span className="sr-only">{t('jobs.edit')}</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={cron.orphaned}
                      onClick={() => setRunning(cron)}
                      title={t('jobs.run')}
                    >
                      <Play />
                      <span className="sr-only">{t('jobs.run')}</span>
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {editing ? (
        <PlatformCronDialog
          cron={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setNotice(t('jobs.saved'));
            void invalidate();
          }}
        />
      ) : null}
      {running ? (
        <RunCronDialog
          cron={running}
          onClose={() => setRunning(null)}
          onQueued={(count) => {
            setRunning(null);
            setNotice(t('jobs.run_queued', { count }));
            void invalidate();
          }}
        />
      ) : null}
    </div>
  );
}

function PlatformCronDialog({
  cron,
  onClose,
  onSaved,
}: {
  cron: CronSummary;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('platform');
  const form = useForm<CronOverrideBody>({
    defaultValues: {
      enabled: cron.defaults.enabled,
      schedule: cron.defaults.schedule,
      timezone: cron.defaults.timezone,
    },
    resolver: typeboxResolver(CronOverrideBody),
  });
  const enabled = form.watch('enabled');
  const schedule = form.watch('schedule');
  const timezone = form.watch('timezone');
  const save = useMutation({
    mutationFn: (body: CronOverrideBody) => platformApi.setPlatformCron(cron.key, body),
    onSuccess: onSaved,
  });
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
            <DialogTitle>{t('jobs.edit_title', { key: cron.key })}</DialogTitle>
            <DialogDescription>{t('jobs.edit_description')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <ErrorAlert error={save.error} />
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={enabled}
                onCheckedChange={(value) => form.setValue('enabled', value === true)}
              />
              {t('jobs:cron.enabled')}
            </label>
            <Field
              label={t('jobs:cron.expression')}
              error={form.formState.errors.schedule?.message}
            >
              {(props) => <Input {...props} {...form.register('schedule')} disabled={!enabled} />}
            </Field>
            <Field label={t('jobs:cron.timezone')} error={form.formState.errors.timezone?.message}>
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

function RunCronDialog({
  cron,
  onClose,
  onQueued,
}: {
  cron: CronSummary;
  onClose: () => void;
  onQueued: (count: number) => void;
}) {
  const { t } = useTranslation('platform');
  const tenants = useQuery({
    ...tenantsQuery({ status: 'active' }),
    enabled: cron.scope === 'tenant',
  });
  const [tenantId, setTenantId] = useState('');
  const run = useMutation({
    mutationFn: () => platformApi.runPlatformCron(cron.key, tenantId || undefined),
    onSuccess: (runs) => onQueued(runs.length),
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('jobs.run_title', { key: cron.key })}</DialogTitle>
          <DialogDescription>
            {cron.scope === 'tenant'
              ? t('jobs.run_tenant_description')
              : t('jobs.run_platform_description')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <ErrorAlert error={run.error ?? tenants.error} />
          {cron.scope === 'tenant' ? (
            <Field label={t('jobs.target_tenant')}>
              {(props) => (
                <Select {...props} value={tenantId} onChange={(e) => setTenantId(e.target.value)}>
                  <option value="">{t('jobs.every_tenant')}</option>
                  {(tenants.data ?? []).map((tenant) => (
                    <option key={tenant.id} value={tenant.id}>
                      {tenant.name} ({tenant.slug})
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common:actions.cancel')}
          </Button>
          <Button type="button" disabled={run.isPending} onClick={() => run.mutate()}>
            {t('jobs.run')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PlatformQueuesTab() {
  const { t } = useTranslation('platform');
  const formatters = useFormatters();
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const overview = useQuery({ ...platformJobsQuery(), refetchInterval: POLL_MS });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: platformKeys.jobs });
  const retry = useMutation({
    mutationFn: (id: string) => platformApi.retryDeadLetter(id),
    onSuccess: () => void invalidate(),
  });
  const discard = useMutation({
    mutationFn: async (id: string) => {
      const ok = await confirm({
        title: t('jobs.discard_title'),
        description: t('jobs.discard_description'),
        confirmLabel: t('jobs.discard'),
        destructive: true,
      });
      if (!ok) return null;
      return platformApi.discardDeadLetter(id);
    },
    onSuccess: (result) => {
      if (result !== null) void invalidate();
    },
  });

  if (overview.isPending) return <Skeleton className="h-40 w-full" />;
  if (overview.error) return <ErrorAlert error={overview.error} />;
  const data = overview.data;
  if (!data) return null;
  const busy = retry.isPending || discard.isPending;

  return (
    <div className="space-y-6">
      <ErrorAlert error={retry.error ?? discard.error} />
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">{t('jobs:queues.backend')}</span>
        <Badge variant="outline">{t(`enums:job_backend.${data.backend}`)}</Badge>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('jobs:queues.queue')}</TableHead>
            <TableHead className="text-right">{t('jobs:queues.queued')}</TableHead>
            <TableHead className="text-right">{t('jobs:queues.active')}</TableHead>
            <TableHead className="text-right">{t('jobs:queues.failed')}</TableHead>
            <TableHead className="text-right">{t('jobs:queues.scheduled')}</TableHead>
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
        <h3 className="text-sm font-medium">{t('jobs:queues.dead_letters')}</h3>
        {data.deadLetters.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('jobs:queues.dead_letters_empty')}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('jobs:queues.job')}</TableHead>
                <TableHead>{t('jobs.tenant')}</TableHead>
                <TableHead>{t('jobs:queues.attempts')}</TableHead>
                <TableHead>{t('jobs:queues.failed_at')}</TableHead>
                <TableHead>{t('jobs:queues.error')}</TableHead>
                <TableHead className="text-right" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.deadLetters.map((letter) => (
                <TableRow key={letter.id}>
                  <TableCell>
                    <div className="font-medium">{letter.name}</div>
                    <div className="text-xs text-muted-foreground">{letter.queue}</div>
                  </TableCell>
                  <TableCell>
                    <code className="text-xs">{letter.tenantId}</code>
                  </TableCell>
                  <TableCell>
                    {letter.attempts}/{letter.maxAttempts}
                  </TableCell>
                  <TableCell title={formatters.dateTime(letter.failedAt)}>
                    {formatters.ago(letter.failedAt)}
                  </TableCell>
                  <TableCell className="max-w-md truncate" title={letter.error ?? ''}>
                    {letter.error ?? '—'}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => retry.mutate(letter.id)}
                      >
                        {t('common:actions.retry')}
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={busy}
                        onClick={() => discard.mutate(letter.id)}
                      >
                        {t('jobs.discard')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
      {dialog}
    </div>
  );
}
