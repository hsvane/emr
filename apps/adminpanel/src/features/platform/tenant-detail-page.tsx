/**
 * One tenant of the platform (spec §6.5–§6.7): status and schema version, provisioning and
 * migration runs, the lifecycle actions (suspend, restore, migrate, retry, abort, delete), the
 * editable settings and the impersonation dialog that opens a support session.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';

import { ImpersonateBody, UpdateTenantBody } from '@mjolnir/schemas';

import { useConfirm } from '@/components/confirm-dialog';
import { ErrorAlert, Field, PageHeader, SubmitButton } from '@/components/form';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { env } from '@/lib/env';
import { useFormatters } from '@/lib/format';
import { applyServerErrors, typeboxResolver } from '@/lib/forms';

import {
  type TenantDetail,
  type TenantMigrationRun,
  platformApi,
  platformKeys,
  tenantQuery,
} from './api.js';
import { DsnField } from './new-tenant-page.js';
import { TenantStatusBadge } from './tenants-page.js';
import { useAuth } from '../auth/session.js';
import { useStepUp } from '../auth/step-up.js';

const RUN_VARIANT: Record<
  TenantMigrationRun['status'],
  'default' | 'secondary' | 'destructive' | 'outline'
> = { running: 'outline', succeeded: 'secondary', failed: 'destructive' };

type Action = 'suspend' | 'restore' | 'migrate' | 'retry' | 'abort' | 'remove';

export function TenantDetailPage() {
  const { id = '' } = useParams();
  const detail = useQuery({
    ...tenantQuery(id),
    // Provisioning and migrations run in the worker: follow them until they settle.
    refetchInterval: (query) =>
      query.state.data?.runs.some((run) => run.status === 'running') ||
      query.state.data?.tenant.status === 'provisioning' ||
      query.state.data?.tenant.status === 'deleting'
        ? 3_000
        : false,
  });

  if (detail.isPending) return <Skeleton className="h-64 w-full" />;
  if (detail.error) return <ErrorAlert error={detail.error} />;
  if (!detail.data) return null;
  return <TenantDetailView detail={detail.data} />;
}

function TenantDetailView({ detail }: { detail: TenantDetail }) {
  const { t } = useTranslation('platform');
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const formatters = useFormatters();
  const { confirm, dialog } = useConfirm();
  const [impersonating, setImpersonating] = useState(false);
  const { tenant } = detail;

  const invalidate = () => queryClient.invalidateQueries({ queryKey: platformKeys.all });
  const act = useMutation({
    mutationFn: async (action: Action) => {
      const ok = await confirm({
        title: t(`actions.${action}.title`, { name: tenant.name }),
        description: t(`actions.${action}.description`),
        confirmLabel: t(`actions.${action}.confirm`),
        destructive: action === 'remove' || action === 'suspend' || action === 'abort',
      });
      if (!ok) return null;
      return stepUp.run(() => platformApi[action](tenant.id));
    },
    onSuccess: async (result) => {
      if (result === null) return;
      await invalidate();
    },
  });

  const canWrite = can('platform.tenants.write');
  const canDelete = can('platform.tenants.delete');
  const canMigrate = can('platform.migrations.run');
  const canProvision = can('platform.tenants.provision');
  const canImpersonate =
    can('platform.tenants.impersonate') && tenant.status === 'active' && !tenant.isSystem;
  const running = detail.runs.some((run) => run.status === 'running');
  const actions: { key: Action; show: boolean; variant?: 'destructive' | 'outline' }[] = [
    { key: 'suspend', show: canWrite && tenant.status === 'active' && !tenant.isSystem },
    { key: 'restore', show: canWrite && tenant.status === 'suspended' },
    { key: 'migrate', show: canMigrate && detail.schemaBehind && tenant.status === 'active' },
    { key: 'retry', show: canProvision && tenant.status === 'provisioning' && !running },
    { key: 'abort', show: canProvision && tenant.status === 'provisioning' && !running },
    {
      key: 'remove',
      show:
        canDelete &&
        (tenant.status === 'active' || tenant.status === 'suspended') &&
        !tenant.isSystem,
      variant: 'destructive',
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={tenant.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <code>{tenant.slug}</code>
            <TenantStatusBadge status={tenant.status} />
            {tenant.isSystem ? <Badge variant="outline">{t('tenants.system')}</Badge> : null}
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {canImpersonate ? (
              <Button variant="outline" onClick={() => setImpersonating(true)}>
                {t('impersonate.action')}
              </Button>
            ) : null}
            {actions
              .filter((action) => action.show)
              .map((action) => (
                <Button
                  key={action.key}
                  variant={action.variant ?? 'outline'}
                  disabled={act.isPending}
                  onClick={() => act.mutate(action.key)}
                >
                  {t(`actions.${action.key}.label`)}
                </Button>
              ))}
          </div>
        }
      />
      <ErrorAlert error={act.error} />
      {detail.failedStep ? (
        <Alert variant="destructive">
          <AlertTitle>{t('detail.failed_step_title')}</AlertTitle>
          <AlertDescription>
            {t('detail.failed_step', { step: detail.failedStep })}
          </AlertDescription>
        </Alert>
      ) : null}
      {tenant.status === 'deleted' ? (
        <Alert>
          <AlertDescription>
            {t('detail.deleted', { when: formatters.dateTime(tenant.deletedAt) })}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t('detail.overview')}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">{t('tenants.db_mode')}</dt>
              <dd>{t(`tenants.db_modes.${tenant.dbMode}`)}</dd>
              <dt className="text-muted-foreground">{t('tenants.schema_version')}</dt>
              <dd className="tabular-nums">
                {tenant.schemaVersion} / {detail.requiredSchemaVersion}
                {detail.schemaBehind ? (
                  <Badge variant="destructive" className="ml-2">
                    {t('health.behind')}
                  </Badge>
                ) : null}
              </dd>
              <dt className="text-muted-foreground">{t('wizard.default_locale')}</dt>
              <dd>{tenant.defaultLocale}</dd>
              <dt className="text-muted-foreground">{t('detail.readonly_replica')}</dt>
              <dd>{detail.hasReadonlyDsn ? t('detail.configured') : t('detail.not_configured')}</dd>
              <dt className="text-muted-foreground">{t('tenants.created')}</dt>
              <dd>{formatters.dateTime(tenant.createdAt)}</dd>
              {tenant.suspendedAt ? (
                <>
                  <dt className="text-muted-foreground">{t('detail.suspended_at')}</dt>
                  <dd>{formatters.dateTime(tenant.suspendedAt)}</dd>
                </>
              ) : null}
              <dt className="text-muted-foreground">{t('detail.active_impersonations')}</dt>
              <dd>{detail.activeImpersonations}</dd>
            </dl>
          </CardContent>
        </Card>
        {canWrite && tenant.status !== 'deleted' && tenant.status !== 'deleting' ? (
          <EditCard detail={detail} />
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('detail.runs')}</CardTitle>
          <CardDescription>{t('detail.runs_description')}</CardDescription>
        </CardHeader>
        <CardContent>
          {detail.runs.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('common:state.empty')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('detail.run_kind')}</TableHead>
                  <TableHead>{t('detail.run_step')}</TableHead>
                  <TableHead>{t('tenants.status')}</TableHead>
                  <TableHead className="text-right">{t('detail.run_versions')}</TableHead>
                  <TableHead>{t('detail.run_started')}</TableHead>
                  <TableHead>{t('detail.run_error')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {detail.runs.map((run) => (
                  <TableRow key={run.id}>
                    <TableCell>{t(`detail.run_kinds.${run.kind}`)}</TableCell>
                    <TableCell>
                      <code className="text-xs">{run.step}</code>
                    </TableCell>
                    <TableCell>
                      <Badge variant={RUN_VARIANT[run.status]}>
                        {t(`detail.run_statuses.${run.status}`)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {run.fromVersion} → {run.toVersion}
                    </TableCell>
                    <TableCell title={formatters.dateTime(run.startedAt)}>
                      {formatters.ago(run.startedAt)}
                    </TableCell>
                    <TableCell className="max-w-md truncate" title={run.error ?? ''}>
                      {run.error ?? '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <p className="text-sm">
        <Link to="/platform/tenants" className="text-muted-foreground hover:underline">
          ← {t('tenants.title')}
        </Link>
      </p>
      {dialog}
      {impersonating ? (
        <ImpersonateDialog
          detail={detail}
          onClose={() => setImpersonating(false)}
          onStarted={(panelUrl) => {
            // The support session lives on the tenant's own panel (its own host in subdomain
            // mode), so a full navigation replaces the platform session cookie scope.
            window.location.assign(panelUrl);
          }}
        />
      ) : null}
    </div>
  );
}

function EditCard({ detail }: { detail: TenantDetail }) {
  const { t } = useTranslation('platform');
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const [saved, setSaved] = useState(false);
  const form = useForm<UpdateTenantBody>({
    defaultValues: {
      name: detail.tenant.name,
      defaultLocale: detail.tenant.defaultLocale,
      readonlyDsn: '',
    },
    resolver: typeboxResolver(UpdateTenantBody),
  });
  const [clearReplica, setClearReplica] = useState(false);
  const save = useMutation({
    mutationFn: (values: UpdateTenantBody) => {
      const body: UpdateTenantBody = {};
      if (values.name && values.name !== detail.tenant.name) body.name = values.name;
      if (values.defaultLocale && values.defaultLocale !== detail.tenant.defaultLocale) {
        body.defaultLocale = values.defaultLocale;
      }
      // The DSN is write-only (spec §14.4): an empty field keeps it, the checkbox removes it.
      if (clearReplica) body.readonlyDsn = null;
      else if (typeof values.readonlyDsn === 'string' && values.readonlyDsn.trim()) {
        body.readonlyDsn = values.readonlyDsn.trim();
      }
      return stepUp.run(() => platformApi.update(detail.tenant.id, body));
    },
    onSuccess: async () => {
      setSaved(true);
      setClearReplica(false);
      form.setValue('readonlyDsn', '');
      await queryClient.invalidateQueries({ queryKey: platformKeys.all });
    },
    onError: (error) => {
      setSaved(false);
      applyServerErrors(form.setError, error);
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('detail.edit')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={form.handleSubmit((values) => save.mutate(values))} className="grid gap-4">
          <ErrorAlert error={save.error} />
          <Field label={t('tenants.name')} error={form.formState.errors.name?.message}>
            {(props) => <Input {...props} {...form.register('name')} />}
          </Field>
          <Field
            label={t('wizard.default_locale')}
            error={form.formState.errors.defaultLocale?.message}
          >
            {(props) => (
              <Select {...props} {...form.register('defaultLocale')}>
                {env.locales.supported.map((locale) => (
                  <option key={locale} value={locale}>
                    {locale}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <DsnField
            label={t('wizard.readonly_dsn')}
            hint={
              detail.hasReadonlyDsn ? t('detail.readonly_dsn_keep') : t('wizard.readonly_dsn_hint')
            }
            error={form.formState.errors.readonlyDsn?.message}
            register={form.register('readonlyDsn')}
            value={() => {
              const value = form.getValues('readonlyDsn');
              return typeof value === 'string' ? value : '';
            }}
          />
          {detail.hasReadonlyDsn ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={clearReplica}
                onChange={(e) => setClearReplica(e.target.checked)}
              />
              {t('detail.readonly_dsn_clear')}
            </label>
          ) : null}
          <div className="flex items-center gap-3">
            <SubmitButton busy={save.isPending}>{t('common:actions.save')}</SubmitButton>
            {saved ? (
              <span className="text-sm text-muted-foreground">{t('common:state.saved')}</span>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function ImpersonateDialog({
  detail,
  onClose,
  onStarted,
}: {
  detail: TenantDetail;
  onClose: () => void;
  onStarted: (panelUrl: string) => void;
}) {
  const { t } = useTranslation('platform');
  const stepUp = useStepUp();
  const form = useForm<ImpersonateBody>({
    defaultValues: { reason: '' },
    resolver: typeboxResolver(ImpersonateBody),
  });
  const start = useMutation({
    mutationFn: (values: ImpersonateBody) =>
      stepUp.run(() => platformApi.impersonate(detail.tenant.id, values.reason.trim())),
    onSuccess: (started) => onStarted(started.panelUrl),
    onError: (error) => {
      applyServerErrors(form.setError, error);
    },
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={form.handleSubmit((values) => start.mutate(values))} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('impersonate.title', { name: detail.tenant.name })}</DialogTitle>
            <DialogDescription>{t('impersonate.description')}</DialogDescription>
          </DialogHeader>
          <ErrorAlert error={start.error} />
          <Field
            label={t('impersonate.reason')}
            hint={t('impersonate.reason_hint')}
            error={form.formState.errors.reason?.message}
          >
            {(props) => <Textarea {...props} rows={3} autoFocus {...form.register('reason')} />}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:actions.cancel')}
            </Button>
            <SubmitButton busy={start.isPending}>{t('impersonate.start')}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
