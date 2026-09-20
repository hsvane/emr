/**
 * Home (spec §16.1): the tenant dashboard (counts and recent activity from `GET /v1/dashboard`,
 * each card only when the session may read it) plus the two bootstrap endpoints,
 * `GET /public/config` and `GET /health/ready`.
 */
import { useQuery } from '@tanstack/react-query';
import { FolderOpen, ScrollText, Users } from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { ErrorAlert } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, tenantLocation } from '@/lib/api';
import { useFormatters } from '@/lib/format';
import {
  publicConfigQuery,
  readinessQuery,
  type HealthReady,
  type PublicConfig,
} from '@/lib/queries';

import { dashboardQuery, type Dashboard } from './api.js';

function errorKey(error: unknown): string {
  if (error instanceof ApiError) return `errors:${error.problem.code}`;
  if (error instanceof TypeError) return 'errors:network_error';
  return 'errors:unknown';
}

function ErrorLine({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useTranslation();
  const key = errorKey(error);
  return (
    <div role="alert" className="flex items-center justify-between gap-4">
      <p className="text-destructive text-sm">{t(key, { defaultValue: t('errors:unknown') })}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        {t('actions.retry')}
      </Button>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium break-all">{children}</dd>
    </div>
  );
}

function LoadingRows({ count }: { count: number }) {
  return (
    <div className="space-y-2" aria-busy="true">
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} className="h-5 w-full" />
      ))}
    </div>
  );
}

const STATUS_VARIANT: Record<HealthReady['status'], 'default' | 'secondary' | 'destructive'> = {
  ok: 'default',
  degraded: 'secondary',
  fail: 'destructive',
};

function ReadinessCard() {
  const { t } = useTranslation();
  const readiness = useQuery(readinessQuery());
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('home.readiness')}</CardTitle>
      </CardHeader>
      <CardContent>
        {readiness.isPending ? <LoadingRows count={4} /> : null}
        {readiness.isError ? (
          <ErrorLine error={readiness.error} onRetry={() => void readiness.refetch()} />
        ) : null}
        {readiness.data ? <ReadinessRows data={readiness.data} /> : null}
      </CardContent>
    </Card>
  );
}

function ReadinessRows({ data }: { data: HealthReady }) {
  const { t } = useTranslation();
  return (
    <dl>
      <Row label={t('home.status_label')}>
        <Badge variant={STATUS_VARIANT[data.status]}>{t(`home.status.${data.status}`)}</Badge>
      </Row>
      <Row label={t('home.release')}>{data.release}</Row>
      <Row label={t('home.config_hash')}>
        <code className="text-xs">{data.config.hash.slice(0, 12)}</code>
      </Row>
      <Row label={t('home.store_backend')}>{data.stores.backend}</Row>
      <Separator className="my-2" />
      <Row label={t('home.dependencies')}>
        {data.dependencies.length === 0 ? (
          <span className="text-muted-foreground">{t('home.no_dependencies')}</span>
        ) : (
          <ul className="space-y-1">
            {data.dependencies.map((dependency) => (
              <li key={dependency.name} className="flex items-center justify-end gap-2">
                {dependency.name}
                <Badge variant={STATUS_VARIANT[dependency.status]}>
                  {t(`home.status.${dependency.status}`)}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </Row>
    </dl>
  );
}

function PublicConfigCard() {
  const { t } = useTranslation();
  const config = useQuery(publicConfigQuery());
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('home.public_config')}</CardTitle>
      </CardHeader>
      <CardContent>
        {config.isPending ? <LoadingRows count={6} /> : null}
        {config.isError ? (
          <ErrorLine error={config.error} onRetry={() => void config.refetch()} />
        ) : null}
        {config.data ? <PublicConfigRows data={config.data} /> : null}
      </CardContent>
    </Card>
  );
}

function PublicConfigRows({ data }: { data: PublicConfig }) {
  const { t } = useTranslation();
  const features: { key: string; enabled: boolean }[] = [
    { key: 'home.feature_client_errors', enabled: data.clientErrors.enabled },
    { key: 'home.feature_perf', enabled: data.perf.slowPageMs > 0 },
    { key: 'home.feature_mfa', enabled: data.mfaMethods.length > 0 },
    { key: 'home.feature_meta', enabled: data.meta.enabled },
    { key: 'home.feature_translation', enabled: data.translation.enabled },
    { key: 'home.feature_ai', enabled: data.ai.enabled },
  ];
  return (
    <dl>
      <Row label={t('home.tenant')}>{data.tenant.name}</Row>
      <Row label={t('home.tenancy_mode')}>{data.tenancy.mode}</Row>
      <Row label={t('home.tenancy_resolution')}>{data.tenancy.resolution}</Row>
      <Row label={t('home.tenant_slug')}>
        <code className="text-xs">{tenantLocation.slug || '—'}</code>
      </Row>
      <Row label={t('home.basename')}>
        <code className="text-xs">{tenantLocation.basename}</code>
      </Row>
      <Row label={t('home.locales')}>
        {data.locales.supported.map((locale) => (
          <Badge
            key={locale}
            variant={locale === data.locales.default ? 'default' : 'outline'}
            className="ml-1"
          >
            {locale}
          </Badge>
        ))}
      </Row>
      <Separator className="my-2" />
      <Row label={t('home.features')}>
        <ul className="flex flex-wrap justify-end gap-1">
          {features.map((feature) => (
            <li key={feature.key}>
              <Badge variant={feature.enabled ? 'default' : 'outline'}>
                {t(feature.key)}: {feature.enabled ? t('home.feature_on') : t('home.feature_off')}
              </Badge>
            </li>
          ))}
        </ul>
      </Row>
    </dl>
  );
}

function CountCard({
  title,
  icon: Icon,
  to,
  value,
  hint,
}: {
  title: string;
  icon: ComponentType<{ className?: string }>;
  to: string;
  value: string;
  hint?: string;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">
          <Link to={to} className="hover:underline">
            {title}
          </Link>
        </CardTitle>
        <Icon className="text-muted-foreground size-4" />
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-semibold tabular-nums">{value}</p>
        {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
      </CardContent>
    </Card>
  );
}

function RecentAudit({ entries }: { entries: NonNullable<Dashboard['audit']> }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  return (
    <Card className="md:col-span-2 lg:col-span-3">
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-sm font-medium">
          <Link to="/audit" className="hover:underline">
            {t('home.recent_audit')}
          </Link>
        </CardTitle>
        <ScrollText className="text-muted-foreground size-4" />
      </CardHeader>
      <CardContent>
        {entries.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('state.empty')}</p>
        ) : (
          <ul className="divide-y text-sm">
            {entries.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-4 py-1.5">
                <span className="min-w-0">
                  <code className="text-xs">{entry.action}</code>
                  <span className="text-muted-foreground block truncate text-xs">
                    {entry.entityType}
                    {entry.entityId ? ` · ${entry.entityId}` : ''}
                  </span>
                </span>
                <span
                  className="text-muted-foreground text-xs whitespace-nowrap"
                  title={formatters.dateTime(entry.createdAt)}
                >
                  {formatters.ago(entry.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function DashboardCards() {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const dashboard = useQuery(dashboardQuery());
  if (dashboard.isPending) {
    return (
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3" aria-busy="true">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
    );
  }
  if (dashboard.isError) return <ErrorAlert error={dashboard.error} />;
  const { users, files, audit } = dashboard.data;
  if (!users && !files && !audit) return null;
  return (
    <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
      {users ? (
        <CountCard
          title={t('home.users')}
          icon={Users}
          to="/users"
          value={formatters.number(users.total)}
          hint={t('home.users_active', { count: users.active })}
        />
      ) : null}
      {files ? (
        <CountCard
          title={t('home.files')}
          icon={FolderOpen}
          to="/files"
          value={formatters.number(files.total)}
        />
      ) : null}
      {audit ? <RecentAudit entries={audit} /> : null}
    </div>
  );
}

export function HomePage() {
  const { t } = useTranslation();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t('home.title')}</h1>
        <p className="text-muted-foreground">{t('home.description')}</p>
      </div>
      <DashboardCards />
      <div className="grid gap-6 lg:grid-cols-2">
        <PublicConfigCard />
        <ReadinessCard />
      </div>
    </div>
  );
}
