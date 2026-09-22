/** Settings page (spec §11.4): the generated form plus step-up and cache invalidation. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorAlert, PageHeader } from '@/components/form';
import { Skeleton } from '@/components/ui/skeleton';

import { settingKeys, settingsApi, settingsQuery } from './api.js';
import { SettingsForm } from './settings-form.js';
import { useAuth } from '../auth/session.js';
import { useStepUp } from '../auth/step-up.js';
import { TranslationHealthCard } from '../translations/health-card.js';

export function SettingsPage() {
  const { t } = useTranslation('settings');
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const settings = useQuery(settingsQuery());
  const { can } = useAuth();

  // SMTP and storage keys answer `step_up_required` (spec §9.5); `run` asks and retries once.
  const onSave = useCallback(
    async (key: string, value: unknown) => {
      const saved = await stepUp.run(() => settingsApi.update(key, value));
      await queryClient.invalidateQueries({ queryKey: settingKeys.all });
      return saved;
    },
    [queryClient, stepUp],
  );

  return (
    <div className="space-y-6">
      <PageHeader title={t('title')} description={t('description')} />
      {settings.isPending ? <Skeleton className="h-40 w-full" /> : null}
      {settings.isError ? <ErrorAlert error={settings.error} /> : null}
      {settings.data && can('settings.write') ? <TranslationHealthCard /> : null}
      {settings.data ? <SettingsForm settings={settings.data} onSave={onSave} /> : null}
    </div>
  );
}
