/**
 * AI › Settings (spec §11.7, §16.2): the effective configuration of the tenant on top, one
 * "Test connection" per capability, and below them the registry form filtered to the `ai` group.
 * Nothing here is hand-written: the form comes from the settings registry like every other group,
 * and credentials keep their step-up (§9.5).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorAlert } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useFormatters } from '@/lib/format';

import { aiApi, aiKeys, aiStatusQuery, type AiStatus, type AiTestResult } from './api.js';
import { useStepUp } from '../auth/step-up.js';
import { settingKeys, settingsApi, settingsQuery } from '../settings/api.js';
import { SettingsForm } from '../settings/settings-form.js';

export function SettingsTab() {
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const status = useQuery(aiStatusQuery());
  const settings = useQuery(settingsQuery());

  // Saving an AI key changes what the status reports, so both caches are dropped together.
  const onSave = useCallback(
    async (key: string, value: unknown) => {
      const saved = await stepUp.run(() => settingsApi.update(key, value));
      await queryClient.invalidateQueries({ queryKey: settingKeys.all });
      await queryClient.invalidateQueries({ queryKey: aiKeys.status });
      return saved;
    },
    [queryClient, stepUp],
  );

  const aiSettings = settings.data?.filter((setting) => setting.group === 'ai') ?? [];

  return (
    <div className="space-y-6">
      {status.isPending ? <Skeleton className="h-48 w-full" /> : null}
      {status.isError ? <ErrorAlert error={status.error} /> : null}
      {status.data ? <StatusCard status={status.data} /> : null}
      {settings.isPending ? <Skeleton className="h-40 w-full" /> : null}
      {settings.isError ? <ErrorAlert error={settings.error} /> : null}
      {settings.data ? <SettingsForm settings={aiSettings} onSave={onSave} /> : null}
    </div>
  );
}

function StatusCard({ status }: { status: AiStatus }) {
  const { t } = useTranslation('ai');
  const formatters = useFormatters();
  const budget = status.budget;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {t('status.title')}
          <Badge variant={status.enabled ? 'default' : 'secondary'}>
            {status.enabled ? t('status.on') : t('status.off')}
          </Badge>
        </CardTitle>
        <CardDescription>{t('status.description')}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6">
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          <Row label={t('status.provider')} value={status.provider} />
          <Row label={t('status.base_url')} value={status.baseUrl ?? '—'} />
          <Row label={t('status.speech_base_url')} value={status.speechBaseUrl ?? '—'} />
          <Row
            label={t('status.credentials')}
            value={status.credentialsConfigured ? t('status.configured') : t('status.missing')}
          />
          <Row
            label={t('status.speech_credentials')}
            value={
              status.speechCredentialsConfigured ? t('status.configured') : t('status.missing')
            }
          />
          <Row
            label={t('status.sync_timeout')}
            value={t('status.seconds', { seconds: Math.round(status.syncTimeoutMs / 1000) })}
          />
          <Row
            label={t('status.store_payloads')}
            value={t(`enums:ai_store_payloads.${status.storePayloads}`)}
          />
          <Row
            label={t('status.budget')}
            value={
              budget.monthlyTokens === 0
                ? t('status.budget_unlimited', { used: formatters.number(budget.usedTokens) })
                : t('status.budget_used', {
                    used: formatters.number(budget.usedTokens),
                    total: formatters.number(budget.monthlyTokens),
                  })
            }
          />
          <Row label={t('status.budget_since')} value={formatters.date(budget.since)} />
          <Row
            label={t('status.agent_confirmation')}
            value={status.agent.requireConfirmation ? t('status.on') : t('status.off')}
          />
          <Row
            label={t('status.agent_tasks')}
            value={
              status.agent.allowedTaskTypes.length > 0
                ? status.agent.allowedTaskTypes.join(', ')
                : t('status.agent_tasks_none')
            }
          />
        </dl>
        <div className="grid gap-2">
          <h3 className="text-sm font-medium">{t('status.capabilities')}</h3>
          {status.capabilities.map((capability) => (
            <CapabilityRow key={capability.capability} capability={capability} />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm">{value}</dd>
    </div>
  );
}

function CapabilityRow({ capability }: { capability: AiStatus['capabilities'][number] }) {
  const { t } = useTranslation('ai');
  const [result, setResult] = useState<AiTestResult | undefined>(undefined);
  const test = useMutation({
    mutationFn: () => aiApi.test(capability.capability),
    onSuccess: (data) => setResult(data),
  });

  // A capability the tenant turned off, the driver cannot do or has no credentials for is not
  // worth a provider call: the button says why instead of spending tokens on a certain failure.
  const ready = capability.enabled && capability.supported && capability.configured;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2">
      <span className="text-sm font-medium">{t(`capabilities.${capability.capability}`)}</span>
      <Badge variant={capability.enabled ? 'default' : 'secondary'}>
        {capability.enabled ? t('status.on') : t('status.off')}
      </Badge>
      {!capability.supported ? <Badge variant="outline">{t('status.unsupported')}</Badge> : null}
      {!capability.configured ? (
        <Badge variant="outline">{t('status.not_configured')}</Badge>
      ) : null}
      <span className="text-xs text-muted-foreground">{capability.model ?? '—'}</span>
      <span className="grow" />
      {result ? (
        <Badge variant={result.ok ? 'default' : 'destructive'}>
          {result.ok
            ? t('status.test_ok', { ms: result.usage.durationMs })
            : t('status.test_failed', { code: result.errorCode ?? 'unknown' })}
        </Badge>
      ) : null}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!ready || test.isPending}
        onClick={() => test.mutate()}
      >
        {t('actions.test')}
      </Button>
      <ErrorAlert error={test.error} className="w-full" />
    </div>
  );
}
