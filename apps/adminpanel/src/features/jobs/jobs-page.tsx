/**
 * Jobs page (spec §12.5–§12.8, §16): system crons with their tenant overrides, routines
 * (scheduled tasks), one-off tasks and the queue overview. The page listens to the tenant event
 * stream and falls back to polling while the stream is down.
 */
import { Radio, RadioTower } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { PageHeader } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

import { CronsTab } from './crons-tab.js';
import { QueuesTab } from './queues-tab.js';
import { RoutinesTab } from './routines-tab.js';
import { TasksTab } from './tasks-tab.js';
import { useTenantEvents } from './use-tenant-events.js';

const TABS = ['crons', 'routines', 'tasks', 'queues'] as const;
type Tab = (typeof TABS)[number];

/** Polling interval used while the event stream is not connected. */
export const POLL_MS = 15_000;

export function JobsPage() {
  const { t } = useTranslation('jobs');
  // The tab lives in the URL so other pages can link into it (the AI playground sends background
  // runs to `/jobs?tab=tasks`) and so a reload keeps whoever is watching a queue where they were.
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab: Tab = TABS.includes(requested as Tab) ? (requested as Tab) : 'crons';
  const setTab = (name: Tab) => {
    const merged = new URLSearchParams(params);
    merged.set('tab', name);
    setParams(merged);
  };
  const { live } = useTenantEvents(['crons', 'tasks']);
  const poll = live ? false : POLL_MS;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('title')}
        description={t('subtitle')}
        actions={
          <Badge
            variant={live ? 'default' : 'secondary'}
            title={live ? t('live.connected') : t('live.polling')}
          >
            {live ? <RadioTower className="size-3" /> : <Radio className="size-3" />}
            {live ? t('live.connected') : t('live.polling')}
          </Badge>
        }
      />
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
            {t(`tabs.${name}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'crons' ? <CronsTab poll={poll} /> : null}
        {tab === 'routines' ? <RoutinesTab poll={poll} /> : null}
        {tab === 'tasks' ? <TasksTab poll={poll} /> : null}
        {tab === 'queues' ? <QueuesTab poll={poll} /> : null}
      </div>
    </div>
  );
}
