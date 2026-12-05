/**
 * One patient in the Screening section, opened by scanning their card (or from the dashboard):
 * the chart section of this device's station. Saving it covers the station and moves the
 * patient on. The Supervisor station shows the general data, Approve / Hold, moves between
 * stations and relinks the card.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, QrCode } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';

import {
  type PatientChart,
  type Round,
  type RoundStation,
  type ScreeningCard,
} from '@mjolnir/schemas';

import { ErrorAlert, Field } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/session';
import { chartKeys, chartQuery } from '@/features/chart/api';
import { MediaTab } from '@/features/chart/media-tab';
import { OtherConsultForm } from '@/features/chart/other-specialties-tab';
import { useCatalog } from '@/features/chart/shared';
import { SideCard } from '@/features/chart/side-card';
import { SpecialtyTab } from '@/features/chart/specialty-tab';
import { roundKeys } from '@/features/rounds/api';
import { HoldDialog } from '@/features/rounds/screening-tab';
import { baseLanguage } from '@/features/translations/display';
import { cn } from '@/lib/utils';

import { entryQuery, screeningApi, screeningKeys, type ScreeningEntry } from './api';
import { unlockAudio } from './beep';
import { CircuitPanel } from './circuit-panel';
import { CIRCUIT, SUPERVISOR } from './device';
import { GeneralDataForm } from './general-form';
import { useStationLabel, useValidStation } from './station-hooks';
import { StationPicker } from './station-picker';
import { VitalsForm } from './vitals-form';

export function ScreeningPatientPage() {
  const { t } = useTranslation('screening');
  const { roundId = '', patientId = '' } = useParams();
  const entry = useQuery(entryQuery(roundId, patientId));
  const chart = useQuery(chartQuery(patientId));
  const round = entry.data?.round;
  const station = useValidStation(round);

  if (entry.isPending || chart.isPending) return <Skeleton className="h-96 w-full" />;
  if (entry.isError) return <ErrorAlert error={entry.error} />;
  if (chart.isError) return <ErrorAlert error={chart.error} />;
  const { card } = entry.data;

  return (
    <div className="space-y-4">
      <Link
        to="/screening"
        className="inline-flex min-h-11 items-center gap-1 text-sm text-primary underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t('back')}
      </Link>
      <div className="grid gap-4 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
        <div className="space-y-3">
          <StationStrip entry={entry.data} />
          <div className="hidden lg:block">
            <SideCard chart={chart.data} />
          </div>
        </div>
        <section className="min-w-0 space-y-4">
          {!station ? (
            <StationPicker round={entry.data.round} />
          ) : station === CIRCUIT ? (
            card.visitId ? (
              <CircuitPanel entry={entry.data} />
            ) : (
              <p className="rounded-lg border p-4 text-sm">{t('not_in_screening')}</p>
            )
          ) : !card.visitId ? (
            <NotInScreening round={entry.data.round} card={card} />
          ) : station === SUPERVISOR ? (
            <SupervisorPanel entry={entry.data} chart={chart.data} />
          ) : (
            <StationSection entry={entry.data} chart={chart.data} stationCode={station} />
          )}
        </section>
      </div>
    </div>
  );
}

/** Name, card, result and the station chips of the patient. */
function StationStrip({ entry }: { entry: ScreeningEntry }) {
  const { t } = useTranslation('screening');
  const label = useStationLabel(entry.round);
  const { card } = entry;
  return (
    <div className="space-y-2 rounded-lg border bg-card p-3">
      <h1 className="text-lg font-semibold">{card.patient.displayName}</h1>
      <p className="text-sm text-muted-foreground">
        {t('age', { years: card.patient.ageYears, months: card.patient.ageMonths % 12 })} ·{' '}
        <span className="font-mono">{card.patient.mrn}</span>
      </p>
      <p className="text-sm">
        {t('col.card')}: <span className="font-mono">{card.cardCode ?? '—'}</span>
        {card.result ? ` · ${t(`result.${card.result}`)}` : ''}
      </p>
      <ul className="flex flex-wrap gap-1" aria-label={t('stations')}>
        {entry.round.stations
          .filter((s) => s.active)
          .map((s) => {
            const covered = card.coveredStations.includes(s.code);
            const here = card.stationCode === s.code;
            return (
              <li
                key={s.code}
                className={
                  covered
                    ? 'inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-xs text-white'
                    : here
                      ? 'rounded-full bg-amber-400 px-2 py-0.5 text-xs text-black'
                      : 'rounded-full border px-2 py-0.5 text-xs text-muted-foreground'
                }
              >
                {covered ? <Check className="size-3" aria-hidden="true" /> : null}
                {label(s.code)}
                <span className="sr-only">
                  {' '}
                  ({t(`cell.${covered ? 'covered' : here ? 'here' : 'pending'}`)})
                </span>
              </li>
            );
          })}
      </ul>
    </div>
  );
}

/** Refreshes the entry, the dashboard and the chart after a change. */
function useRefresh(roundId: string, patientId: string) {
  const queryClient = useQueryClient();
  return (next?: ScreeningEntry) => {
    if (next) queryClient.setQueryData(screeningKeys.entry(roundId, patientId), next);
    else void queryClient.invalidateQueries({ queryKey: screeningKeys.entry(roundId, patientId) });
    void queryClient.invalidateQueries({ queryKey: roundKeys.screening(roundId) });
    void queryClient.invalidateQueries({ queryKey: chartKeys.all(patientId) });
  };
}

/** The patient has no visit in this round yet: add them (with their card). */
function NotInScreening({ round, card }: { round: Round; card: ScreeningCard }) {
  const { t } = useTranslation('screening');
  const refresh = useRefresh(round.id, card.patient.id);
  const [code, setCode] = useState('');
  const arrive = useMutation({
    mutationFn: () => screeningApi.arrive(round.id, card.patient.id, code.trim() || undefined),
    onSuccess: () => refresh(),
  });
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <p className="text-sm">{t('not_in_screening')}</p>
      <Field label={t('add.card_code')}>
        {(props) => (
          <Input
            {...props}
            className="min-h-11 font-mono"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={64}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        )}
      </Field>
      <ErrorAlert error={arrive.error} />
      <Button className="min-h-11" disabled={arrive.isPending} onClick={() => arrive.mutate()}>
        {t('add.to_screening')}
      </Button>
    </div>
  );
}

/** After a covered station: confirmation and the way to the next patient. */
function CoveredNotice({ entry }: { entry: ScreeningEntry }) {
  const { t } = useTranslation('screening');
  const navigate = useNavigate();
  const label = useStationLabel(entry.round);
  const { card } = entry;
  const allCovered = entry.round.stations
    .filter((s) => s.active)
    .every((s) => card.coveredStations.includes(s.code));
  return (
    <Alert className="border-emerald-600">
      <AlertDescription className="space-y-2">
        <p className="font-medium">
          {allCovered ? t('covered.all') : t('covered.next', { station: label(card.stationCode) })}
        </p>
        <Button
          className="min-h-11"
          onClick={() => {
            unlockAudio();
            void navigate('/screening?scan=1');
          }}
        >
          <QrCode aria-hidden="true" />
          {t('covered.scan_next')}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/** The chart section of a station; saving it covers the station. */
function StationSection({
  entry,
  chart,
  stationCode,
}: {
  entry: ScreeningEntry;
  chart: PatientChart;
  stationCode: string;
}) {
  const { t, i18n } = useTranslation('screening');
  const { me } = useAuth();
  const label = useStationLabel(entry.round);
  const specialty = useCatalog('specialty', chart.patient.organizationId);
  const refresh = useRefresh(entry.round.id, chart.patient.id);
  const [covered, setCovered] = useState(false);
  const station = entry.round.stations.find((s) => s.code === stationCode) as RoundStation;
  const section = station.chartSection;
  const visitId = entry.card.visitId as string;
  const translate = me.features.translation.enabled ? baseLanguage(i18n.language) : '';

  const cover = useMutation({
    mutationFn: () => screeningApi.cover(visitId, stationCode),
    onSuccess: (next) => {
      refresh(next);
      setCovered(true);
    },
  });
  const onSaved = () => cover.mutate();
  const already = entry.card.coveredStations.includes(stationCode);

  let body;
  if (section === 'general') body = <GeneralDataForm chart={chart} onSaved={onSaved} />;
  else if (section === 'vitals')
    body = <VitalsForm chart={chart} roundId={entry.round.id} onSaved={onSaved} />;
  else if (section === 'media')
    body = (
      <div className="space-y-3">
        <MediaTab chart={chart} roundId={entry.round.id} onSaved={onSaved} />
        <Button variant="outline" className="min-h-11" onClick={onSaved}>
          {t('section.finish_station')}
        </Button>
      </div>
    );
  else if (section === 'other')
    body = chart.editableSpecialties.includes('other') ? (
      <OtherConsultForm
        inline
        patientId={chart.patient.id}
        defaultSpecialty={label(stationCode)}
        roundId={entry.round.id}
        onSaved={onSaved}
      />
    ) : (
      <p className="text-sm text-muted-foreground">{t('section.view_only')}</p>
    );
  else
    body = (
      <SpecialtyTab
        chart={chart}
        specialtyCode={section}
        label={specialty.label(section)}
        translate={translate}
        roundId={entry.round.id}
        onSaved={onSaved}
        autoOpenNote={!already}
      />
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">
          {t('section.title', { station: label(stationCode) })}
        </h2>
        {already ? (
          <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-xs text-white">
            {t('cell.covered')}
          </span>
        ) : null}
      </div>
      {entry.card.result ? (
        <Alert>
          <AlertDescription>
            {t('section.finished', { result: t(`result.${entry.card.result}`) })}
          </AlertDescription>
        </Alert>
      ) : null}
      <ErrorAlert error={cover.error} />
      {covered ? <CoveredNotice entry={entry} /> : null}
      {body}
      {/* Data saved elsewhere (the full chart) or a cover that failed: finish the station by hand. */}
      {!already && !covered && section !== 'media' ? (
        <Button variant="outline" className="min-h-11" disabled={cover.isPending} onClick={onSaved}>
          <Check aria-hidden="true" />
          {t('section.finish_station')}
        </Button>
      ) : null}
    </div>
  );
}

/** Supervisor: general data, Approve / Hold, move to a station, relink the card. */
function SupervisorPanel({ entry, chart }: { entry: ScreeningEntry; chart: PatientChart }) {
  const { t } = useTranslation('screening');
  const label = useStationLabel(entry.round);
  const refresh = useRefresh(entry.round.id, chart.patient.id);
  const { card } = entry;
  const visitId = card.visitId as string;
  const [target, setTarget] = useState('');
  const [code, setCode] = useState(card.cardCode ?? '');
  const [holding, setHolding] = useState(false);

  const move = useMutation({
    mutationFn: () => screeningApi.move(visitId, target),
    onSuccess: () => refresh(),
  });
  const approve = useMutation({
    mutationFn: () => screeningApi.approve(visitId),
    onSuccess: () => refresh(),
  });
  const stationState = useMutation({
    mutationFn: (args: { stationCode: string; covered: boolean }) =>
      screeningApi.setStationState(visitId, args.stationCode, args.covered),
    onSuccess: (next) => refresh(next),
  });
  const relink = useMutation({
    mutationFn: (value: string | null) => screeningApi.setCard(visitId, value),
    onSuccess: (next) => refresh(next),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('supervisor.title')}</h2>
        <Button asChild variant="outline" className="min-h-11">
          <Link to={`/patients/${chart.patient.id}`}>{t('supervisor.full_chart')}</Link>
        </Button>
      </div>

      <section className="space-y-3 rounded-lg border p-4">
        <h3 className="font-semibold">{t('supervisor.decision')}</h3>
        {card.result ? (
          <p className="text-sm">{t(`result.${card.result}`)}</p>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t('supervisor.covered_count', {
              covered: card.coveredStations.length,
              total: entry.round.stations.filter((s) => s.active).length,
            })}
          </p>
        )}
        <ErrorAlert error={approve.error} />
        {card.result === null ? (
          <div className="flex flex-wrap gap-2">
            <Button
              className="min-h-11"
              disabled={approve.isPending}
              onClick={() => approve.mutate()}
            >
              {t('supervisor.approve')}
            </Button>
            <Button variant="outline" className="min-h-11" onClick={() => setHolding(true)}>
              {t('supervisor.hold')}
            </Button>
          </div>
        ) : null}
      </section>

      <section className="space-y-3 rounded-lg border p-4">
        <h3 className="font-semibold">{t('supervisor.stations')}</h3>
        <ul className="divide-y">
          {entry.round.stations
            .filter((s) => s.active)
            .map((s) => {
              const covered = card.coveredStations.includes(s.code);
              return (
                <li key={s.code} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="text-sm">
                    {label(s.code)}
                    {card.stationCode === s.code ? ` · ${t('cell.here')}` : ''}
                  </span>
                  <Select
                    aria-label={label(s.code)}
                    className={cn(
                      'min-h-11 w-auto',
                      covered && 'border-emerald-600 text-emerald-700 dark:text-emerald-400',
                    )}
                    value={covered ? 'covered' : 'pending'}
                    disabled={stationState.isPending}
                    onChange={(e) =>
                      stationState.mutate({
                        stationCode: s.code,
                        covered: e.target.value === 'covered',
                      })
                    }
                  >
                    <option value="pending">{t('cell.pending')}</option>
                    <option value="covered">{t('cell.covered')}</option>
                  </Select>
                </li>
              );
            })}
        </ul>
        <ErrorAlert error={stationState.error} />
      </section>

      <section className="space-y-3 rounded-lg border p-4">
        <h3 className="font-semibold">{t('supervisor.move')}</h3>
        <div className="flex flex-wrap items-end gap-2">
          <Select
            aria-label={t('supervisor.move')}
            className="min-h-11 w-auto"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value="">{t('station.placeholder')}</option>
            {entry.round.stations
              .filter((s) => s.active)
              .map((s) => (
                <option key={s.code} value={s.code}>
                  {label(s.code)}
                </option>
              ))}
          </Select>
          <Button
            variant="outline"
            className="min-h-11"
            disabled={!target || move.isPending}
            onClick={() => move.mutate()}
          >
            {t('supervisor.send')}
          </Button>
        </div>
        <ErrorAlert error={move.error} />
      </section>

      <section className="space-y-3 rounded-lg border p-4">
        <h3 className="font-semibold">{t('supervisor.card')}</h3>
        <div className="flex flex-wrap items-end gap-2">
          <Input
            aria-label={t('add.card_code')}
            className="min-h-11 w-56 font-mono"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={64}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <Button
            variant="outline"
            className="min-h-11"
            disabled={!code.trim() || relink.isPending}
            onClick={() => relink.mutate(code.trim())}
          >
            {t('supervisor.link_card')}
          </Button>
          {card.cardCode ? (
            <Button
              variant="ghost"
              className="min-h-11"
              disabled={relink.isPending}
              onClick={() => {
                setCode('');
                relink.mutate(null);
              }}
            >
              {t('supervisor.unlink_card')}
            </Button>
          ) : null}
        </div>
        <ErrorAlert error={relink.error} />
      </section>

      <section className="space-y-3">
        <h3 className="font-semibold">{t('supervisor.general')}</h3>
        <GeneralDataForm chart={chart} />
      </section>

      {holding ? (
        <HoldDialog
          round={entry.round}
          card={card}
          visitId={visitId}
          onClose={() => setHolding(false)}
          onDone={() => {
            setHolding(false);
            refresh();
          }}
        />
      ) : null}
    </div>
  );
}
