/** One round: header, section tabs and the tab bodies (plan/16). */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, NavLink, useParams } from 'react-router';

import { ErrorAlert, PageHeader } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { DailyPlanTab } from '@/features/surgery/daily-plan-tab';
import { PlanningTab } from '@/features/surgery/planning-tab';
import { PostopTab } from '@/features/surgery/postop-tab';
import { todayIso, useFormatters } from '@/lib/format';
import { cn } from '@/lib/utils';

import { roundQuery, type Round } from './api.js';
import { DocumentsTab } from './documents-tab.js';
import { hasSurgery } from './round-dates.js';
import { ScreeningTab } from './screening-tab.js';
import { SetupTab } from './setup-tab.js';

const TABS = ['setup', 'screening', 'planning', 'daily-plan', 'postop', 'documents'] as const;
/** Tabs that only exist for a round with surgery days. */
const SURGERY_TABS: readonly Tab[] = ['planning', 'daily-plan', 'postop'];
type Tab = (typeof TABS)[number];

const isTab = (value: string | undefined): value is Tab => TABS.includes(value as Tab);

const tabsOf = (round: Round): readonly Tab[] =>
  hasSurgery(round) ? TABS : TABS.filter((tab) => !SURGERY_TABS.includes(tab));

/** Screening during the screening date (or always, without surgery), else planning. */
function defaultTab(round: Round, today = todayIso()): Tab {
  return round.screeningDate === today || !hasSurgery(round) ? 'screening' : 'planning';
}

export function RoundPage() {
  const { id = '', tab } = useParams();
  const round = useQuery(roundQuery(id));
  if (round.isPending) return <Skeleton className="h-40 w-full" />;
  if (round.isError) return <ErrorAlert error={round.error} />;
  if (!isTab(tab) || !tabsOf(round.data).includes(tab))
    return <Navigate to={`/rounds/${id}/${defaultTab(round.data)}`} replace />;
  return <RoundShell round={round.data} tab={tab} />;
}

function RoundShell({ round, tab }: { round: Round; tab: Tab }) {
  const { t } = useTranslation('rounds');
  const formatters = useFormatters();
  const dates = [
    round.screeningDate
      ? t('header.screening', { date: formatters.wall.date(round.screeningDate) })
      : null,
    ...(hasSurgery(round)
      ? [
          t('header.surgery', {
            from: formatters.wall.date(round.surgeryStartDate),
            to: formatters.wall.date(round.surgeryEndDate),
          }),
          t('header.tables', { count: round.tablesCount }),
        ]
      : [t('header.no_surgery')]),
  ].filter(Boolean);

  return (
    <div className="space-y-4">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {round.name}
            <Badge variant="outline">{t(`statuses.${round.status}`)}</Badge>
          </span>
        }
        description={`${t(`types.${round.type}`)} · ${round.hospital} · ${dates.join(' · ')}`}
        actions={
          <Button asChild variant="outline" className="min-h-11">
            <Link to="/rounds">{t('common:actions.back')}</Link>
          </Button>
        }
      />
      <nav aria-label={t('tabs.label')} className="-mx-1 flex gap-1 overflow-x-auto border-b px-1">
        {tabsOf(round).map((key) => (
          <NavLink
            key={key}
            to={`/rounds/${round.id}/${key}`}
            className={cn(
              'inline-flex min-h-11 items-center whitespace-nowrap border-b-2 px-3 text-sm font-medium',
              key === tab
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
            aria-current={key === tab ? 'page' : undefined}
          >
            {t(`tabs.${key}`)}
          </NavLink>
        ))}
      </nav>
      {tab === 'setup' ? <SetupTab round={round} /> : null}
      {tab === 'screening' ? <ScreeningTab round={round} /> : null}
      {tab === 'planning' ? <PlanningTab roundId={round.id} /> : null}
      {tab === 'daily-plan' ? <DailyPlanTab roundId={round.id} /> : null}
      {tab === 'postop' ? <PostopTab roundId={round.id} /> : null}
      {tab === 'documents' ? <DocumentsTab round={round} /> : null}
    </div>
  );
}
