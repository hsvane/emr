/** Round setup (plan/16, wireframe "RoundSetup"): round fields, durations, stations, candidates. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, GripVertical, X } from 'lucide-react';
import { useDeferredValue, useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { FIXED_CHART_SECTIONS, OTHER_SPECIALTY } from '@mjolnir/schemas';

import { DatePicker } from '@/components/date-picker';
import { ErrorAlert, Field, SubmitButton } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/session';
import { activeEntries, catalogQuery, labelOf } from '@/features/emr/api';
import { FlagBadge, StatusBadge } from '@/features/emr/status-badge';
import { applyServerErrors } from '@/lib/forms';

import {
  candidatesQuery,
  patientSearchQuery,
  roundKeys,
  roundsApi,
  type Round,
  type RoundCandidate,
  type RoundStation,
} from './api.js';
import { roundDateRules } from './round-dates.js';
import { moveItem, stationCodeOf } from './station-logic.js';

export function SetupTab({ round }: { round: Round }) {
  const { can } = useAuth();
  const editable = can('rounds.manage');
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="space-y-6">
        <RoundFields round={round} editable={editable} />
        <Durations round={round} editable={editable} />
      </div>
      <div className="space-y-6">
        <Stations round={round} editable={editable} />
        <Candidates round={round} editable={editable || can('patients.write')} />
      </div>
    </div>
  );
}

// --- round fields ---------------------------------------------------------------------------

interface FieldValues {
  /** Not editable here; carried for the date rules. */
  type: Round['type'];
  name: string;
  hospital: string;
  cityMunicipalityCode: string;
  status: Round['status'];
  screeningDate: string;
  surgeryStartDate: string;
  surgeryEndDate: string;
  tablesCount: number;
  firstCaseTime: string;
  closeTime: string;
  turnoverMinutes: number;
}

const valuesOf = (round: Round): FieldValues => ({
  type: round.type,
  name: round.name,
  hospital: round.hospital,
  cityMunicipalityCode: round.cityMunicipalityCode ?? '',
  status: round.status,
  screeningDate: round.screeningDate ?? '',
  surgeryStartDate: round.surgeryStartDate ?? '',
  surgeryEndDate: round.surgeryEndDate ?? '',
  tablesCount: round.tablesCount,
  firstCaseTime: round.firstCaseTime,
  closeTime: round.closeTime,
  turnoverMinutes: round.turnoverMinutes,
});

function useInvalidateRound(roundId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: roundKeys.detail(roundId) }),
      queryClient.invalidateQueries({ queryKey: ['rounds', 'list'] }),
    ]);
}

function RoundFields({ round, editable }: { round: Round; editable: boolean }) {
  const { t, i18n } = useTranslation('rounds');
  const invalidate = useInvalidateRound(round.id);
  const cities = useQuery(catalogQuery('municipality', round.organizationId));
  const form = useForm<FieldValues>({ defaultValues: valuesOf(round) });
  useEffect(() => {
    form.reset(valuesOf(round));
  }, [form, round]);

  const save = useMutation({
    mutationFn: (v: FieldValues) =>
      roundsApi.update(round.id, {
        name: v.name.trim(),
        hospital: v.hospital.trim(),
        cityMunicipalityCode: v.cityMunicipalityCode || null,
        status: v.status,
        screeningDate: v.screeningDate || null,
        surgeryStartDate: v.surgeryStartDate || null,
        surgeryEndDate: v.surgeryEndDate || null,
        tablesCount: Number(v.tablesCount),
        firstCaseTime: v.firstCaseTime,
        closeTime: v.closeTime,
        turnoverMinutes: Number(v.turnoverMinutes),
      }),
    onSuccess: invalidate,
    onError: (error) => {
      applyServerErrors(form.setError, error);
    },
  });
  const errors = form.formState.errors;
  const required = t('form.required');
  const dateRules = roundDateRules(required, t('form.screening_required'));
  const surgeryHint = round.type === 'local' ? t('fields.surgery_optional_hint') : undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('setup.round')}</CardTitle>
        <CardDescription>{t('setup.round_hint')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={form.handleSubmit((v) => save.mutate(v))}
          className="grid gap-4 sm:grid-cols-2"
        >
          <div className="sm:col-span-2">
            <ErrorAlert error={save.error} />
            {save.isSuccess && !form.formState.isDirty ? (
              <Alert>
                <AlertDescription>{t('common:state.saved')}</AlertDescription>
              </Alert>
            ) : null}
          </div>
          <Field label={t('fields.name')} error={errors.name?.message}>
            {(props) => (
              <Input
                {...props}
                disabled={!editable}
                className="min-h-11"
                {...form.register('name', { required })}
              />
            )}
          </Field>
          <Field label={t('fields.hospital')} error={errors.hospital?.message}>
            {(props) => (
              <Input
                {...props}
                disabled={!editable}
                className="min-h-11"
                {...form.register('hospital', { required })}
              />
            )}
          </Field>
          <Field
            label={t('fields.city')}
            hint={t('fields.city_hint')}
            error={errors.cityMunicipalityCode?.message}
          >
            {(props) => (
              <Select
                {...props}
                disabled={!editable}
                className="min-h-11"
                {...form.register('cityMunicipalityCode', { required })}
              >
                <option value="">{t('fields.choose_city')}</option>
                {activeEntries(cities.data, [round.cityMunicipalityCode]).map((entry) => (
                  <option key={entry.code} value={entry.code}>
                    {labelOf(entry.labels, i18n.language, entry.code)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('fields.status')}>
            {(props) => (
              <Select
                {...props}
                disabled={!editable}
                className="min-h-11"
                {...form.register('status')}
              >
                {(['planning', 'active', 'closed'] as const).map((s) => (
                  <option key={s} value={s}>
                    {t(`statuses.${s}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('fields.screening_date')} error={errors.screeningDate?.message}>
            {(props) => (
              <Controller
                control={form.control}
                name="screeningDate"
                rules={dateRules.screeningDate}
                render={({ field }) => (
                  <DatePicker
                    {...props}
                    mode="date"
                    clearable
                    disabled={!editable}
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              />
            )}
          </Field>
          <Field
            label={t('fields.surgery_start')}
            hint={surgeryHint}
            error={errors.surgeryStartDate?.message}
          >
            {(props) => (
              <Controller
                control={form.control}
                name="surgeryStartDate"
                rules={dateRules.surgeryStartDate}
                render={({ field }) => (
                  <DatePicker
                    {...props}
                    mode="date"
                    clearable={round.type === 'local'}
                    disabled={!editable}
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              />
            )}
          </Field>
          <Field
            label={t('fields.surgery_end')}
            hint={surgeryHint}
            error={errors.surgeryEndDate?.message}
          >
            {(props) => (
              <Controller
                control={form.control}
                name="surgeryEndDate"
                rules={dateRules.surgeryEndDate}
                render={({ field }) => (
                  <DatePicker
                    {...props}
                    mode="date"
                    clearable={round.type === 'local'}
                    disabled={!editable}
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              />
            )}
          </Field>
          <Field label={t('fields.tables')} error={errors.tablesCount?.message}>
            {(props) => (
              <Input
                {...props}
                type="number"
                min={1}
                max={12}
                disabled={!editable}
                className="min-h-11"
                {...form.register('tablesCount', { valueAsNumber: true })}
              />
            )}
          </Field>
          <Field label={t('fields.turnover')} error={errors.turnoverMinutes?.message}>
            {(props) => (
              <Input
                {...props}
                type="number"
                min={0}
                max={120}
                disabled={!editable}
                className="min-h-11"
                {...form.register('turnoverMinutes', { valueAsNumber: true })}
              />
            )}
          </Field>
          <Field label={t('fields.first_case')} error={errors.firstCaseTime?.message}>
            {(props) => (
              <Input
                {...props}
                type="time"
                disabled={!editable}
                className="min-h-11 font-mono"
                {...form.register('firstCaseTime')}
              />
            )}
          </Field>
          <Field label={t('fields.close_time')} error={errors.closeTime?.message}>
            {(props) => (
              <Input
                {...props}
                type="time"
                disabled={!editable}
                className="min-h-11 font-mono"
                {...form.register('closeTime')}
              />
            )}
          </Field>
          {editable ? (
            <div className="flex justify-end sm:col-span-2">
              <SubmitButton busy={save.isPending} className="min-h-11">
                {t('setup.save_round')}
              </SubmitButton>
            </div>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}

// --- durations ------------------------------------------------------------------------------

function Durations({ round, editable }: { round: Round; editable: boolean }) {
  const { t, i18n } = useTranslation('rounds');
  const invalidate = useInvalidateRound(round.id);
  const procedures = useQuery(catalogQuery('procedure', round.organizationId));
  const [edited, setEdited] = useState<Record<string, string>>({});
  const shown = activeEntries(procedures.data, Object.keys(round.durations));
  const minutes: Record<string, string> = {};
  for (const entry of shown) {
    const standard = round.durations[entry.code];
    const fallback = entry.meta?.defaultMinutes;
    const value = standard ?? (typeof fallback === 'number' ? fallback : undefined);
    minutes[entry.code] = edited[entry.code] ?? (value === undefined ? '' : String(value));
  }

  const save = useMutation({
    mutationFn: () => {
      const durations: Record<string, number> = {};
      for (const [code, value] of Object.entries(minutes)) {
        if (value.trim() !== '' && Number.isFinite(Number(value)))
          durations[code] = Math.round(Number(value));
      }
      return roundsApi.putDurations(round.id, durations);
    },
    onSuccess: async () => {
      await invalidate();
      setEdited({});
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('setup.durations')}</CardTitle>
        <CardDescription>{t('setup.durations_hint')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ErrorAlert error={save.error ?? procedures.error} />
        {procedures.isPending ? <Skeleton className="h-24 w-full" /> : null}
        <ul className="divide-y rounded-md border">
          {shown.map((entry) => {
            const name = labelOf(entry.labels, i18n.language, entry.code);
            const id = `duration-${entry.code}`;
            return (
              <li key={entry.code} className="flex items-center justify-between gap-3 px-3 py-2">
                <label htmlFor={id} className="text-sm">
                  {name}{' '}
                  <span className="font-mono text-xs text-muted-foreground">{entry.code}</span>
                </label>
                <span className="flex items-center gap-2">
                  <Input
                    id={id}
                    type="number"
                    min={0}
                    max={720}
                    step={15}
                    disabled={!editable}
                    className="min-h-11 w-24 font-mono"
                    value={minutes[entry.code] ?? ''}
                    onChange={(event) =>
                      setEdited((prev) => ({ ...prev, [entry.code]: event.target.value }))
                    }
                  />
                  <span className="text-xs text-muted-foreground">{t('setup.minutes')}</span>
                </span>
              </li>
            );
          })}
        </ul>
        {editable ? (
          <div className="flex items-center justify-end gap-3">
            {save.isSuccess ? (
              <span className="text-sm text-muted-foreground">{t('common:state.saved')}</span>
            ) : null}
            <Button className="min-h-11" disabled={save.isPending} onClick={() => save.mutate()}>
              {t('setup.save_durations')}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

// --- stations -------------------------------------------------------------------------------

interface StationItem {
  key: string;
  code: string;
  labels: Record<string, string>;
  kind: 'required' | 'optional';
  active: boolean;
  isCustom: boolean;
  /** Chart section opened in the Screening section; sent only when `chartSectionSet`. */
  chartSection: string;
  chartSectionSet: boolean;
}

const itemsOf = (stations: RoundStation[]): StationItem[] =>
  [...stations].sort((a, b) => a.sort - b.sort).map((station) => ({ ...station, key: station.id }));

function Stations({ round, editable }: { round: Round; editable: boolean }) {
  // Re-mount the editor when the saved circuit changes so its local draft starts from it.
  const signature = JSON.stringify(round.stations);
  return <StationsEditor key={signature} round={round} editable={editable} />;
}

function StationsEditor({ round, editable }: { round: Round; editable: boolean }) {
  const { t, i18n } = useTranslation('rounds');
  const invalidate = useInvalidateRound(round.id);
  const [items, setItems] = useState<StationItem[]>(() => itemsOf(round.stations));
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [newName, setNewName] = useState('');
  const [dirty, setDirty] = useState(false);
  const specialties = useQuery(catalogQuery('specialty', round.organizationId));
  const sectionOptions = [
    ...FIXED_CHART_SECTIONS.map((code) => ({ code, label: t(`setup.sections.${code}`) })),
    ...activeEntries(specialties.data).map((entry) => ({
      code: entry.code,
      label: labelOf(entry.labels, i18n.language, entry.code),
    })),
  ];

  const update = (next: StationItem[]) => {
    setItems(next);
    setDirty(true);
  };
  const patch = (index: number, change: Partial<StationItem>) =>
    update(items.map((item, i) => (i === index ? { ...item, ...change } : item)));

  const save = useMutation({
    mutationFn: () =>
      roundsApi.putStations(
        round.id,
        items.map(({ code, labels, kind, active, chartSection, chartSectionSet }) => ({
          code,
          labels,
          kind,
          active,
          chartSection: chartSectionSet ? chartSection : null,
        })),
      ),
    onSuccess: invalidate,
  });
  const reset = useMutation({
    mutationFn: () => roundsApi.resetStations(round.id),
    onSuccess: invalidate,
  });

  const add = () => {
    const name = newName.trim();
    if (!name) return;
    const labels = { en: name, es: name };
    update([
      ...items,
      {
        key: `new-${items.length}-${name}`,
        code: stationCodeOf(
          name,
          items.map((i) => i.code),
        ),
        labels,
        kind: 'optional',
        active: true,
        isCustom: true,
        chartSection: OTHER_SPECIALTY,
        chartSectionSet: false,
      },
    ]);
    setNewName('');
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('setup.stations')}</CardTitle>
        <CardDescription>{t('setup.stations_hint')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ErrorAlert error={save.error ?? reset.error} />
        <ol className="space-y-1">
          {items.map((item, index) => {
            const label = labelOf(item.labels, i18n.language, item.code);
            return (
              <li
                key={item.key}
                draggable={editable}
                onDragStart={() => setDragFrom(index)}
                onDragOver={(event) => {
                  if (editable) event.preventDefault();
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragFrom !== null) update(moveItem(items, dragFrom, index));
                  setDragFrom(null);
                }}
                onDragEnd={() => setDragFrom(null)}
                className="flex min-h-11 items-center gap-2 rounded-md border bg-card px-2 py-1"
              >
                {editable ? (
                  <GripVertical
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                ) : null}
                <Checkbox
                  checked={item.active}
                  disabled={!editable}
                  aria-label={t('setup.use_station', { name: label })}
                  onCheckedChange={(checked) => patch(index, { active: checked === true })}
                />
                <span className="w-5 shrink-0 text-center font-mono text-xs text-muted-foreground">
                  {index + 1}
                </span>
                <span
                  className={
                    item.active
                      ? 'min-w-0 flex-1 truncate text-sm'
                      : 'min-w-0 flex-1 truncate text-sm text-muted-foreground line-through'
                  }
                >
                  {label}
                </span>
                <button
                  type="button"
                  disabled={!editable}
                  onClick={() =>
                    patch(index, { kind: item.kind === 'required' ? 'optional' : 'required' })
                  }
                  className="min-h-8 rounded-full border px-2 text-xs"
                >
                  {t(`setup.kinds.${item.kind}`)}
                </button>
                <Select
                  aria-label={t('setup.chart_section', { name: label })}
                  title={t('setup.chart_section', { name: label })}
                  disabled={!editable}
                  className="h-8 w-36 shrink-0 text-xs"
                  value={item.chartSection}
                  onChange={(event) =>
                    patch(index, { chartSection: event.target.value, chartSectionSet: true })
                  }
                >
                  {sectionOptions.map((option) => (
                    <option key={option.code} value={option.code}>
                      {option.label}
                    </option>
                  ))}
                </Select>
                {editable ? (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t('setup.move_up')}
                      disabled={index === 0}
                      onClick={() => update(moveItem(items, index, index - 1))}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t('setup.move_down')}
                      disabled={index === items.length - 1}
                      onClick={() => update(moveItem(items, index, index + 1))}
                    >
                      <ArrowDown />
                    </Button>
                    {item.isCustom ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t('setup.remove_station', { name: label })}
                        onClick={() => update(items.filter((_, i) => i !== index))}
                      >
                        <X />
                      </Button>
                    ) : null}
                  </>
                ) : null}
              </li>
            );
          })}
        </ol>
        {editable ? (
          <>
            <div className="flex items-end gap-2">
              <Field label={t('setup.new_station')} className="flex-1">
                {(props) => (
                  <Input
                    {...props}
                    value={newName}
                    className="min-h-11"
                    placeholder={t('setup.new_station_placeholder')}
                    onChange={(event) => setNewName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        add();
                      }
                    }}
                  />
                )}
              </Field>
              <Button type="button" variant="outline" className="min-h-11" onClick={add}>
                {t('setup.add_station')}
              </Button>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <Button
                type="button"
                variant="ghost"
                className="min-h-11"
                disabled={reset.isPending}
                onClick={() => reset.mutate()}
              >
                {t('setup.reset_stations')}
              </Button>
              <Button
                className="min-h-11"
                disabled={!dirty || save.isPending}
                onClick={() => save.mutate()}
              >
                {t('setup.save_stations')}
              </Button>
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

// --- candidates -----------------------------------------------------------------------------

function Candidates({ round, editable }: { round: Round; editable: boolean }) {
  const { t } = useTranslation('rounds');
  const queryClient = useQueryClient();
  const invalidate = useInvalidateRound(round.id);
  const candidates = useQuery(candidatesQuery(round.id));
  const [q, setQ] = useState('');
  const search = useQuery(patientSearchQuery(useDeferredValue(q)));

  const refresh = async () => {
    await Promise.all([
      invalidate(),
      queryClient.invalidateQueries({ queryKey: roundKeys.candidates(round.id) }),
    ]);
  };
  const add = useMutation({
    mutationFn: (patientId: string) => roundsApi.addCandidates(round.id, [patientId]),
    onSuccess: async () => {
      setQ('');
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (patientId: string) => roundsApi.removeCandidate(round.id, patientId),
    onSuccess: refresh,
  });

  const rows: RoundCandidate[] = candidates.data ?? [];
  const present = new Set(rows.map((row) => row.patient.id));
  const results = (search.data?.items ?? []).filter((patient) => !present.has(patient.id));
  const count = (status: string) =>
    rows.filter((row) => row.patient.candidacyStatus === status).length;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('setup.candidates')}</CardTitle>
        <CardDescription>{t('setup.candidates_hint')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ErrorAlert error={candidates.error ?? add.error ?? remove.error} />
        <div className="grid grid-cols-4 gap-2 text-center text-xs">
          {(['ready', 'on_hold', 'candidate'] as const).map((status) => (
            <div key={status} className="rounded-md border p-2">
              <strong className="block font-mono text-lg">{count(status)}</strong>
              {t(`common:emr_status.${status}`)}
            </div>
          ))}
          <div className="rounded-md border p-2">
            <strong className="block font-mono text-lg">
              {rows.filter((r) => r.patient.outOfTown).length}
            </strong>
            {t('setup.out_of_town')}
          </div>
        </div>
        {editable ? (
          <div className="space-y-2">
            <Field label={t('setup.add_candidate')}>
              {(props) => (
                <Input
                  {...props}
                  type="search"
                  value={q}
                  className="min-h-11"
                  placeholder={t('setup.search_placeholder')}
                  onChange={(event) => setQ(event.target.value)}
                />
              )}
            </Field>
            {results.length > 0 ? (
              <ul className="divide-y rounded-md border">
                {results.map((patient) => (
                  <li
                    key={patient.id}
                    className="flex items-center justify-between gap-2 px-3 py-1"
                  >
                    <span className="min-w-0 truncate text-sm">
                      {patient.displayName}{' '}
                      <span className="font-mono text-xs text-muted-foreground">{patient.mrn}</span>
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      className="min-h-11"
                      disabled={add.isPending}
                      onClick={() => add.mutate(patient.id)}
                    >
                      {t('setup.add')}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {candidates.isPending ? <Skeleton className="h-20 w-full" /> : null}
        {rows.length === 0 && candidates.isSuccess ? (
          <p className="text-sm text-muted-foreground">{t('setup.no_candidates')}</p>
        ) : null}
        <ul className="divide-y rounded-md border">
          {rows.map((row) => (
            <li key={row.patient.id} className="flex items-center gap-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <Link
                  to={`/patients/${row.patient.id}`}
                  className="block truncate text-sm font-medium hover:underline"
                >
                  {row.patient.displayName}
                </Link>
                <span className="font-mono text-xs text-muted-foreground">{row.patient.mrn}</span>
              </div>
              {row.patient.outOfTown ? (
                <FlagBadge tone="out_of_town">{t('setup.out_of_town')}</FlagBadge>
              ) : null}
              <StatusBadge status={row.patient.candidacyStatus} />
              {editable ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('setup.remove_candidate', { name: row.patient.displayName })}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(row.patient.id)}
                >
                  <X />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
