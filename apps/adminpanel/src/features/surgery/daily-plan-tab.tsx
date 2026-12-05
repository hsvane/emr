/**
 * Daily OR plan (plan/16, wireframe "DailyPlan"): the printable list per OR table. Provisional
 * until the HTC example arrives (design/README.md). Printing is landscape US letter; the style
 * element below exists only while this tab is mounted so other pages keep their print layout.
 */
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorAlert } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { FlagBadge } from '@/features/emr/status-badge';
import { useFormatters } from '@/lib/format';
import { cn } from '@/lib/utils';

import { daysBetween, dailyPlanQuery } from './api.js';
import { clockOf, useAgeText, useCatalog } from './labels.js';

const PRINT_CSS = `
@page { size: letter landscape; margin: 12mm; }
@media print {
  aside, header, nav, [data-slot="sidebar"] { display: none !important; }
  body, main { background: #fff !important; }
}
`;

export function DailyPlanTab({ roundId }: { roundId: string }) {
  const { t } = useTranslation('surgery');
  const { wall } = useFormatters();
  const ageText = useAgeText();
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const plan = useQuery(dailyPlanQuery(roundId, picked));
  const procedures = useCatalog('procedure', plan.data?.round.organizationId);

  if (plan.isPending) return <Skeleton className="h-80 w-full" />;
  if (plan.isError) return <ErrorAlert error={plan.error} />;
  const { round, date, tables } = plan.data;
  // The tab is hidden for a round without surgery days; a direct link lands here.
  if (!date || !round.surgeryStartDate || !round.surgeryEndDate)
    return <p className="text-sm text-muted-foreground">{t('no_surgery_days')}</p>;
  const days = daysBetween(round.surgeryStartDate, round.surgeryEndDate);

  const sideText = (side: 'left' | 'right' | 'bilateral') =>
    side === 'left' ? t('side_left') : side === 'right' ? t('side_right') : t('side_bilateral');

  const alertText = (alert: string) =>
    alert === 'overrun'
      ? t('overrun')
      : alert.startsWith('allergy:')
        ? t('allergy', { substance: alert.slice('allergy:'.length) })
        : alert;

  return (
    <div className="space-y-4">
      <style>{PRINT_CSS}</style>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div role="tablist" aria-label={t('surgery_day')} className="flex flex-wrap gap-1.5">
          {days.map((d) => (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={d === date}
              onClick={() => setPicked(d)}
              className={cn(
                'min-h-11 rounded-lg border px-4 text-sm font-medium',
                d === date
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'bg-card hover:bg-muted',
              )}
            >
              {wall.date(d)}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline">{t('provisional')}</Badge>
          <Button onClick={() => window.print()}>
            <Printer />
            {t('print')}
          </Button>
        </div>
      </div>

      <div className="space-y-1">
        <h2 className="text-lg font-semibold">
          {t('daily_title', { name: round.name })} ·{' '}
          <span className="font-mono">{wall.date(date)}</span>
        </h2>
        <p className="text-sm text-muted-foreground">
          {round.hospital} · {t('provisional_note')}
        </p>
      </div>

      {tables.map((table) => (
        <section key={table.tableNo} className="space-y-2 break-inside-avoid">
          <h3 className="text-base font-semibold">{t('table', { n: table.tableNo })}</h3>
          {table.cases.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('column_empty')}</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-left text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">{t('col_time')}</th>
                    <th className="px-3 py-2">{t('col_patient')}</th>
                    <th className="px-3 py-2">{t('col_age')}</th>
                    <th className="px-3 py-2">{t('col_weight')}</th>
                    <th className="px-3 py-2">{t('col_diagnosis')}</th>
                    <th className="px-3 py-2">{t('col_procedure')}</th>
                    <th className="px-3 py-2">{t('col_alerts')}</th>
                    <th className="px-3 py-2">{t('col_guardian_phone')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {table.cases.map((item) => (
                    <tr key={item.caseId} className="align-top">
                      <td className="px-3 py-2 font-mono whitespace-nowrap">
                        {clockOf(wall.time, item.start)}–{clockOf(wall.time, item.end)}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium">{item.patient.displayName}</div>
                        <div className="font-mono text-xs text-muted-foreground">
                          {item.patient.mrn}
                        </div>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{ageText(item.patient)}</td>
                      <td className="px-3 py-2 font-mono whitespace-nowrap">
                        {item.weight ?? '—'}
                      </td>
                      <td className="px-3 py-2">
                        {item.patient.cleftDiagnosis ? (
                          <span className="font-mono">
                            {item.patient.cleftDiagnosis.code}
                            {item.patient.cleftDiagnosis.side
                              ? ` · ${sideText(item.patient.cleftDiagnosis.side)}`
                              : ''}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {item.procedures.map((c) => procedures.label(c)).join(' + ')}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {item.alerts.map((alert) => (
                            <FlagBadge
                              key={alert}
                              tone={alert === 'overrun' ? 'overdue' : 'out_of_town'}
                            >
                              {alertText(alert)}
                            </FlagBadge>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2 font-mono whitespace-nowrap">
                        {item.guardianPhone ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
