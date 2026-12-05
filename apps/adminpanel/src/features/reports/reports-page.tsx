/**
 * Program reports (plan/19): seen, operated, Not operated, procedures, holds, complications and
 * patients by status for an organization / round / date range, plus the contacts CSV export
 * (the task `patients.contacts_export`, downloaded through the task result URL like the Jobs page).
 */
import { useMutation, useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SMART_LISTS } from '@mjolnir/schemas';

import { DatePicker } from '@/components/date-picker';
import { ErrorAlert, Field, PageHeader } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/session';
import { useFormatters } from '@/lib/format';

import { AgeReportCard } from './age-report.js';
import { programReportQuery, reportsApi, roundsListQuery } from './api.js';
import { catalogLabels, catalogQuery } from '../emr/api.js';
import { useOrgFilter } from '../emr/org-context.js';

const POLL_MS = 1500;
const POLL_TRIES = 40;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Runs the contacts export, waits for it and returns the download URL of the CSV. */
async function runExport(params: Record<string, unknown>): Promise<string> {
  const started = await reportsApi.exportContacts(params);
  for (let i = 0; i < POLL_TRIES; i += 1) {
    const task = await reportsApi.task(started.id);
    if (task.status === 'succeeded') return (await reportsApi.taskResult(task.id)).url;
    if (task.status === 'failed' || task.status === 'cancelled') throw new Error(task.status);
    await sleep(POLL_MS);
  }
  throw new Error('timeout');
}

function CatalogBars({
  title,
  rows,
  labels,
  empty,
}: {
  title: string;
  rows: { code: string; count: number }[];
  labels?: Map<string, string>;
  empty: string;
}) {
  const formatters = useFormatters();
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{empty}</p>
        ) : (
          <ul className="space-y-2">
            {rows.map((row) => (
              <li
                key={row.code}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1"
              >
                <span className="truncate text-sm">{labels?.get(row.code) ?? row.code}</span>
                <span className="text-sm font-medium tabular-nums">
                  {formatters.number(row.count)}
                </span>
                <div className="col-span-2 h-2 rounded-full bg-muted">
                  <div
                    className="h-2 rounded-full bg-primary"
                    style={{ width: `${(row.count / max) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export function ReportsPage() {
  const { t, i18n } = useTranslation('reports');
  const { can } = useAuth();
  const formatters = useFormatters();
  const { organizationId } = useOrgFilter();
  const [roundId, setRoundId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [list, setList] = useState('');

  const rounds = useQuery(roundsListQuery(organizationId));
  const report = useQuery(programReportQuery({ organizationId, roundId, from, to }));
  const procedures = useQuery(catalogQuery('procedure', organizationId));
  const notOperatedReasons = useQuery(catalogQuery('not_operated_reason', organizationId));
  const holdReasons = useQuery(catalogQuery('hold_reason', organizationId));

  const download = useMutation({
    mutationFn: () =>
      runExport({ ...(organizationId ? { organizationId } : {}), ...(list ? { list } : {}) }),
    onSuccess: (url) => {
      window.open(url, '_blank', 'noopener');
    },
  });

  const data = report.data;
  const proceduresLabels = catalogLabels(procedures.data, i18n.language);
  const notOperatedLabels = catalogLabels(notOperatedReasons.data, i18n.language);
  const holdLabels = catalogLabels(holdReasons.data, i18n.language);
  const statusRows = (data?.byStatus ?? []).map((row) => ({ code: row.status, count: row.count }));
  const statusLabels = new Map(
    statusRows.map((row) => [
      row.code,
      t(`common:emr_status.${row.code}`, { defaultValue: row.code }),
    ]),
  );
  const empty = t('empty');

  return (
    <div className="space-y-6">
      <PageHeader title={t('title')} description={t('description')} />

      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-3">
          <Field label={t('filters.round')}>
            {(props) => (
              <Select
                {...props}
                value={roundId}
                onChange={(event) => setRoundId(event.target.value)}
              >
                <option value="">{t('filters.all_rounds')}</option>
                {(rounds.data ?? []).map((round) => (
                  <option key={round.id} value={round.id}>
                    {round.name} Â·{' '}
                    {formatters.wall.date(round.surgeryStartDate ?? round.screeningDate ?? '')}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('filters.from')}>
            {(props) => (
              <DatePicker
                {...props}
                mode="date"
                clearable
                value={from}
                max={to || undefined}
                onChange={setFrom}
              />
            )}
          </Field>
          <Field label={t('filters.to')}>
            {(props) => (
              <DatePicker
                {...props}
                mode="date"
                clearable
                value={to}
                min={from || undefined}
                onChange={setTo}
              />
            )}
          </Field>
        </CardContent>
      </Card>

      <ErrorAlert error={report.error} />
      {report.isPending ? <Skeleton className="h-32 w-full" /> : null}

      {data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            {(
              [
                ['seen', data.seen],
                ['operated', data.operated],
                ['not_operated', data.notOperated],
              ] as const
            ).map(([key, value]) => (
              <Card key={key}>
                <CardContent className="space-y-1 pt-6">
                  <p className="text-sm text-muted-foreground">{t(`totals.${key}`)}</p>
                  <p className="text-3xl font-semibold tabular-nums">{formatters.number(value)}</p>
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <CatalogBars
              title={t('sections.by_procedure')}
              rows={data.byProcedure}
              labels={proceduresLabels}
              empty={empty}
            />
            <CatalogBars
              title={t('sections.not_operated_by_reason')}
              rows={data.notOperatedByReason}
              labels={notOperatedLabels}
              empty={empty}
            />
            <CatalogBars
              title={t('sections.holds_by_reason')}
              rows={data.holdsByReason}
              labels={holdLabels}
              empty={empty}
            />
            <CatalogBars
              title={t('sections.by_status')}
              rows={statusRows}
              labels={statusLabels}
              empty={empty}
            />
          </div>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('sections.complications')}</CardTitle>
            </CardHeader>
            <CardContent>
              {data.complications.length === 0 ? (
                <p className="text-sm text-muted-foreground">{empty}</p>
              ) : (
                <ul className="divide-y">
                  {data.complications.map((item) => (
                    <li key={item.caseId} className="py-2 text-sm">
                      <span className="font-medium">{item.patientName}</span>
                      <span className="text-muted-foreground"> â€” {item.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}

      <AgeReportCard filters={{ organizationId, roundId, from, to }} />

      {/* Tasks need `jobs.read` besides the type's permission (§12.6): org admins, not every reader. */}
      {can('reports.read') && can('jobs.read') ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('export.title')}</CardTitle>
            <CardDescription>{t('export.description')}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-end gap-4">
            <Field label={t('export.list')} className="min-w-56">
              {(props) => (
                <Select {...props} value={list} onChange={(event) => setList(event.target.value)}>
                  <option value="">{t('export.all_patients')}</option>
                  {SMART_LISTS.map((key) => (
                    <option key={key} value={key}>
                      {t(`export.lists.${key}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Button onClick={() => download.mutate()} disabled={download.isPending}>
              <Download aria-hidden="true" />
              {download.isPending ? t('export.preparing') : t('export.button')}
            </Button>
          </CardContent>
          <CardContent>
            <ErrorAlert error={download.error} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
