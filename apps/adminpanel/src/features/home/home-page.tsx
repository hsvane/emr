/** Home: the two bootstrap endpoints, `GET /public/config` and `GET /health/ready` (plan Stage 1). */
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, tenantLocation } from '@/lib/api';
import {
  publicConfigQuery,
  readinessQuery,
  type HealthReady,
  type PublicConfig,
} from '@/lib/queries';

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

export function HomePage() {
  const { t } = useTranslation();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t('home.title')}</h1>
        <p className="text-muted-foreground">{t('home.description')}</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <PublicConfigCard />
        <ReadinessCard />
      </div>
    </div>
  );
}
