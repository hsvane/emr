/**
 * Tenants of the platform (spec §6.5, §17.3): list with status and schema version, filters, the
 * health check of every tenant database and the entry point of the provisioning wizard.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, RefreshCw, Search } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';

import { ErrorAlert, Field, PageHeader } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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

import {
  TENANT_STATUSES,
  type TenantFilters,
  type TenantStatus,
  tenantsHealthQuery,
  tenantsQuery,
} from './api.js';
import { useAuth } from '../auth/session.js';

const STATUS_VARIANT: Record<TenantStatus, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  provisioning: 'outline',
  active: 'secondary',
  suspended: 'destructive',
  deleting: 'destructive',
  deleted: 'outline',
};

export function TenantStatusBadge({ status }: { status: TenantStatus }) {
  const { t } = useTranslation('platform');
  return <Badge variant={STATUS_VARIANT[status]}>{t(`tenants.statuses.${status}`)}</Badge>;
}

function isStatus(value: string | null): value is TenantStatus {
  return value !== null && (TENANT_STATUSES as string[]).includes(value);
}

export function TenantsPage() {
  const { t } = useTranslation('platform');
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const status = params.get('status');
  const filters: TenantFilters = {
    q: params.get('q') ?? undefined,
    status: isStatus(status) ? status : undefined,
  };
  const [search, setSearch] = useState(filters.q ?? '');
  const setFilter = (next: Partial<Record<'q' | 'status', string | undefined>>) => {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value);
      else merged.delete(key);
    }
    setParams(merged);
  };
  const tenants = useQuery({ ...tenantsQuery(filters), placeholderData: keepPreviousData });
  const formatters = useFormatters();

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('tenants.title')}
        description={t('tenants.description')}
        actions={
          can('platform.tenants.provision') ? (
            <Button asChild>
              <Link to="/platform/tenants/new">
                <Plus />
                {t('tenants.create')}
              </Link>
            </Button>
          ) : null
        }
      />
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setFilter({ q: search.trim() || undefined });
        }}
      >
        <Field label={t('tenants.search')} className="min-w-64 flex-1">
          {(props) => (
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                {...props}
                type="search"
                className="pl-8"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          )}
        </Field>
        <Field label={t('tenants.status')}>
          {(props) => (
            <Select
              {...props}
              value={filters.status ?? ''}
              onChange={(e) => setFilter({ status: e.target.value || undefined })}
            >
              <option value="">{t('tenants.all_statuses')}</option>
              {TENANT_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {t(`tenants.statuses.${value}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Button type="submit" variant="outline">
          {t('common:actions.search')}
        </Button>
      </form>

      <ErrorAlert error={tenants.error} />
      {tenants.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : tenants.data ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('tenants.name')}</TableHead>
              <TableHead>{t('tenants.status')}</TableHead>
              <TableHead>{t('tenants.db_mode')}</TableHead>
              <TableHead className="text-right">{t('tenants.schema_version')}</TableHead>
              <TableHead>{t('tenants.created')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tenants.data.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground">
                  {t('common:state.empty')}
                </TableCell>
              </TableRow>
            ) : null}
            {tenants.data.map((tenant) => (
              <TableRow key={tenant.id}>
                <TableCell>
                  <Link
                    to={`/platform/tenants/${tenant.id}`}
                    className="font-medium hover:underline"
                  >
                    {tenant.name}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {tenant.slug}
                    {tenant.isSystem ? ` · ${t('tenants.system')}` : ''}
                  </div>
                </TableCell>
                <TableCell>
                  <TenantStatusBadge status={tenant.status} />
                </TableCell>
                <TableCell>{t(`tenants.db_modes.${tenant.dbMode}`)}</TableCell>
                <TableCell className="text-right tabular-nums">{tenant.schemaVersion}</TableCell>
                <TableCell title={formatters.dateTime(tenant.createdAt)}>
                  {formatters.ago(tenant.createdAt)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}

      <HealthCard />
    </div>
  );
}

function HealthCard() {
  const { t } = useTranslation('platform');
  const formatters = useFormatters();
  const health = useQuery({ ...tenantsHealthQuery(), enabled: false });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('health.title')}</CardTitle>
        <CardDescription>{t('health.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            disabled={health.isFetching}
            onClick={() => void health.refetch()}
          >
            <RefreshCw className={health.isFetching ? 'animate-spin' : undefined} />
            {t('health.check')}
          </Button>
          {health.data ? (
            <span className="text-sm text-muted-foreground">
              {t('health.required_version', { version: health.data.requiredSchemaVersion })}
              {health.data.lastMigrationAt
                ? ` · ${t('health.last_migration', { when: formatters.dateTime(health.data.lastMigrationAt) })}`
                : ''}
            </span>
          ) : null}
        </div>
        <ErrorAlert error={health.error} />
        {health.data ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('tenants.slug')}</TableHead>
                <TableHead>{t('tenants.status')}</TableHead>
                <TableHead>{t('health.database')}</TableHead>
                <TableHead className="text-right">{t('health.latency')}</TableHead>
                <TableHead className="text-right">{t('tenants.schema_version')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {health.data.tenants.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell>
                    <Link to={`/platform/tenants/${entry.id}`} className="hover:underline">
                      {entry.slug}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <TenantStatusBadge status={entry.status} />
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={entry.database === 'error' ? 'destructive' : 'outline'}
                      title={entry.error ?? undefined}
                    >
                      {t(`health.databases.${entry.database}`)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {entry.latencyMs === null ? '—' : `${entry.latencyMs} ms`}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {entry.schemaVersion}
                    {entry.schemaBehind ? (
                      <Badge variant="destructive" className="ml-2">
                        {t('health.behind')}
                      </Badge>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
      </CardContent>
    </Card>
  );
}
