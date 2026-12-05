/**
 * Age report: patients with their age today and the count per age range (< 1, 1–3, 3–10, 10–18,
 * ≥ 18). With a round or dates, the patients seen in screening there; otherwise every patient.
 */
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { ErrorAlert } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useFormatters } from '@/lib/format';

import { ageReportQuery, type ReportFilters } from './api.js';

const BOM = String.fromCharCode(0xfeff);
const csvCell = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;

export function AgeReportCard({ filters }: { filters: ReportFilters }) {
  const { t } = useTranslation('reports');
  const fmt = useFormatters();
  const report = useQuery(ageReportQuery(filters));
  const data = report.data;
  const max = Math.max(1, ...(data?.byRange ?? []).map((row) => row.count));
  const age = (years: number, months: number) =>
    years >= 1 ? t('ages.years', { count: years }) : t('ages.months', { count: months });

  const downloadCsv = () => {
    if (!data) return;
    const header = [
      t('ages.col_mrn'),
      t('ages.col_name'),
      t('ages.col_birth_date'),
      t('ages.col_age_years'),
      t('ages.col_age_months'),
      t('ages.col_range'),
    ];
    const lines = [
      header.map(csvCell).join(','),
      ...data.patients.map((p) =>
        [p.mrn, p.name, p.birthDate, p.ageYears, p.ageMonths, t(`ages.ranges.${p.range}`)]
          .map(csvCell)
          .join(','),
      ),
      '',
      ...data.byRange.map((row) =>
        [t(`ages.ranges.${row.range}`), row.count].map(csvCell).join(','),
      ),
      [t('ages.total'), data.total].map(csvCell).join(','),
    ];
    const blob = new Blob([`${BOM}${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ages-${data.on}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div className="space-y-1.5">
          <CardTitle className="text-base">{t('ages.title')}</CardTitle>
          <CardDescription>{t('ages.description')}</CardDescription>
        </div>
        <Button variant="outline" disabled={!data || data.total === 0} onClick={downloadCsv}>
          <Download aria-hidden="true" />
          {t('ages.download')}
        </Button>
      </CardHeader>
      <CardContent className="space-y-6">
        <ErrorAlert error={report.error} />
        {report.isPending ? <Skeleton className="h-32 w-full" /> : null}
        {data ? (
          <>
            <ul className="space-y-2">
              {data.byRange.map((row) => (
                <li
                  key={row.range}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1"
                >
                  <span className="text-sm">{t(`ages.ranges.${row.range}`)}</span>
                  <span className="text-sm font-medium tabular-nums">
                    {fmt.number(row.count)}
                    {data.total > 0 ? (
                      <span className="ml-2 text-muted-foreground">
                        {Math.round((row.count / data.total) * 100)}%
                      </span>
                    ) : null}
                  </span>
                  <div className="col-span-2 h-2 rounded-full bg-muted">
                    <div
                      className="h-2 rounded-full bg-primary"
                      style={{ width: `${(row.count / max) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
              <li className="flex justify-between border-t pt-2 text-sm font-semibold">
                <span>{t('ages.total')}</span>
                <span className="tabular-nums">{fmt.number(data.total)}</span>
              </li>
            </ul>
            {data.patients.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('empty')}</p>
            ) : (
              <div className="max-h-[32rem] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-card">
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th scope="col" className="py-1 pr-3 font-medium">
                        {t('ages.col_name')}
                      </th>
                      <th scope="col" className="py-1 pr-3 font-medium">
                        {t('ages.col_mrn')}
                      </th>
                      <th scope="col" className="py-1 pr-3 font-medium">
                        {t('ages.col_birth_date')}
                      </th>
                      <th scope="col" className="py-1 pr-3 font-medium">
                        {t('ages.col_age')}
                      </th>
                      <th scope="col" className="py-1 font-medium">
                        {t('ages.col_range')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.patients.map((p) => (
                      <tr key={p.id} className="border-b last:border-0">
                        <td className="py-1.5 pr-3">
                          <Link className="hover:underline" to={`/patients/${p.id}`}>
                            {p.name}
                          </Link>
                        </td>
                        <td className="py-1.5 pr-3 font-mono text-xs">{p.mrn}</td>
                        <td className="py-1.5 pr-3">{fmt.wall.date(p.birthDate)}</td>
                        <td className="py-1.5 pr-3 tabular-nums">{age(p.ageYears, p.ageMonths)}</td>
                        <td className="py-1.5">{t(`ages.ranges.${p.range}`)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
