/**
 * AI page (spec §11.7, §16.2). The section only exists when the platform switch is on; inside it
 * the *Settings* and *Lessons* tabs belong to `ai.manage` and the rest to `ai.use`, so a reader
 * never sees a tab whose calls would answer `403`.
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { PageHeader } from '@/components/form';
import { cn } from '@/lib/utils';

import { InteractionsTab } from './interactions-tab.js';
import { LessonsTab } from './lessons-tab.js';
import { PlaygroundTab } from './playground-tab.js';
import { SettingsTab } from './settings-tab.js';
import { useAuth } from '../auth/session.js';

const TABS = ['settings', 'playground', 'interactions', 'lessons'] as const;
type Tab = (typeof TABS)[number];

/** Permission each tab needs; the page shows the first one the principal is allowed to open. */
const TAB_PERMISSION: Record<Tab, string> = {
  settings: 'ai.manage',
  playground: 'ai.use',
  interactions: 'ai.use',
  lessons: 'ai.manage',
};

export function AiPage() {
  const { t } = useTranslation('ai');
  const { can } = useAuth();
  const tabs = useMemo(() => TABS.filter((name) => can(TAB_PERMISSION[name])), [can]);
  const [tab, setTab] = useState<Tab | undefined>(undefined);
  const active = tab && tabs.includes(tab) ? tab : tabs[0];

  return (
    <div className="space-y-6">
      <PageHeader title={t('title')} description={t('subtitle')} />
      <div role="tablist" className="flex flex-wrap gap-1 border-b">
        {tabs.map((name) => (
          <button
            key={name}
            role="tab"
            type="button"
            aria-selected={active === name}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm',
              active === name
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
        {active === 'settings' ? <SettingsTab /> : null}
        {active === 'playground' ? <PlaygroundTab /> : null}
        {active === 'interactions' ? <InteractionsTab /> : null}
        {active === 'lessons' ? <LessonsTab /> : null}
      </div>
    </div>
  );
}
