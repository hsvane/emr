/**
 * Settings page (spec §11.4, §16.5): the generated form split into tabs of related groups, plus
 * step-up and cache invalidation. The tab lives in the URL so it survives a reload and can be
 * linked to.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { ErrorAlert, PageHeader } from '@/components/form';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

import { settingKeys, settingsApi, settingsQuery } from './api.js';
import { type SettingsTab, tabOfGroup, tabsOf } from './schema.js';
import { SettingsForm } from './settings-form.js';
import { authKeys } from '../auth/api.js';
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
      // `/auth/me` carries the display formats (spec §16.5); refresh it so dates update at once.
      if (key.startsWith('general.'))
        await queryClient.invalidateQueries({ queryKey: authKeys.me });
      return saved;
    },
    [queryClient, stepUp],
  );

  const [params, setParams] = useSearchParams();
  const tabs = useMemo(() => tabsOf(settings.data ?? []), [settings.data]);
  const requested = params.get('tab') as SettingsTab | null;
  const tab: SettingsTab | undefined = requested && tabs.includes(requested) ? requested : tabs[0];
  const setTab = (name: SettingsTab) => {
    const merged = new URLSearchParams(params);
    merged.set('tab', name);
    setParams(merged, { replace: true });
  };
  const visible = useMemo(
    () => (settings.data ?? []).filter((setting) => tabOfGroup(setting.group) === tab),
    [settings.data, tab],
  );

  return (
    <div className="space-y-6">
      <PageHeader title={t('title')} description={t('description')} />
      {settings.isPending ? <Skeleton className="h-40 w-full" /> : null}
      {settings.isError ? <ErrorAlert error={settings.error} /> : null}
      {settings.data && tabs.length > 0 ? (
        <>
          <div role="tablist" className="flex flex-wrap gap-1 border-b">
            {tabs.map((name) => (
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
                {t(`tabs.${name}`)}
              </button>
            ))}
          </div>
          <div role="tabpanel" className="space-y-6">
            {tab === 'translation' && can('settings.write') ? <TranslationHealthCard /> : null}
            <SettingsForm settings={visible} onSave={onSave} />
          </div>
        </>
      ) : null}
    </div>
  );
}
