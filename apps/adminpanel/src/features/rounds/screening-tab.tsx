/** Screening board (plan/16, wireframe "Screening"): arrival, stations, Approve / Hold. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { DatePicker } from '@/components/date-picker';
import { ErrorAlert, Field, SubmitButton } from '@/components/form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/session';
import { activeEntries, catalogQuery, labelOf } from '@/features/emr/api';
import { useOrg } from '@/features/emr/org-context';
import { FlagBadge } from '@/features/emr/status-badge';
import { useFormatters } from '@/lib/format';
import { fieldErrorsOf } from '@/lib/request';
import { cn } from '@/lib/utils';

import {
  patientSearchQuery,
  roundKeys,
  roundsApi,
  screeningQuery,
  type Round,
  type ScreeningBoard,
  type ScreeningCard,
} from './api.js';

type ColumnKey = 'not_arrived' | 'done' | string;

export function ScreeningTab({ round }: { round: Round }) {
  const { t, i18n } = useTranslation('rounds');
  const { can } = useAuth();
  const { specialties } = useOrg();
  const queryClient = useQueryClient();
  const board = useQuery(screeningQuery(round.id));
  const [mine, setMine] = useState(false);
  const [walkIn, setWalkIn] = useState(false);
  const [holding, setHolding] = useState<ScreeningCard | null>(null);
  const canRun = can('screening.run');

  const publish = (next: ScreeningBoard) => {
    queryClient.setQueryData(roundKeys.screening(round.id), next);
    void queryClient.invalidateQueries({ queryKey: roundKeys.candidates(round.id) });
  };
  const arrive = useMutation({
    mutationFn: (patientId: string) => roundsApi.arrive(round.id, patientId),
    onSuccess: publish,
  });
  const advance = useMutation({
    mutationFn: (args: { visitId: string; toStation?: string; result?: 'approved' | 'on_hold' }) =>
      roundsApi.advance(args.visitId, {
        ...(args.toStation ? { toStation: args.toStation } : {}),
        ...(args.result ? { result: args.result } : {}),
      }),
    onSuccess: publish,
  });

  if (board.isPending) return <Skeleton className="h-60 w-full" />;
  if (board.isError) return <ErrorAlert error={board.error} />;
  const data = board.data;

  const stationLabel = (code: string) => {
    const station = data.round.stations.find((s) => s.code === code);
    return station ? labelOf(station.labels, i18n.language, code) : code;
  };
  const activeCodes = data.columns.map((column) => column.stationCode);
  const mineCodes = new Set(activeCodes.filter((code) => specialties.includes(code)));
  const canFilter = mineCodes.size > 0;
  const visible = (code: ColumnKey) =>
    !mine || !canFilter || code === 'not_arrived' || code === 'done' || mineCodes.has(code);

  const stats = [
    { key: 'not_arrived', n: data.notArrived.length },
    { key: 'in_progress', n: data.columns.reduce((sum, column) => sum + column.cards.length, 0) },
    { key: 'approved', n: data.done.filter((card) => card.result === 'approved').length },
    { key: 'on_hold', n: data.done.filter((card) => card.result === 'on_hold').length },
  ];

  const nextOf = (code: string | null): string | null => {
    const index = code ? activeCodes.indexOf(code) : -1;
    return index >= 0 ? (activeCodes[index + 1] ?? null) : null;
  };

  const cardView = (card: ScreeningCard, column: ColumnKey) => (
    <PatientCard key={card.patient.id} card={card} busy={arrive.isPending || advance.isPending}>
      {canRun && column === 'not_arrived' ? (
        <Button className="min-h-11 w-full" onClick={() => arrive.mutate(card.patient.id)}>
          {t('screening.arrived')}
        </Button>
      ) : null}
      {canRun && card.visitId && card.result === null && column !== 'not_arrived' ? (
        <div className="space-y-2">
          {nextOf(column) ? (
            <Button
              className="min-h-11 w-full"
              onClick={() =>
                advance.mutate({
                  visitId: card.visitId as string,
                  toStation: nextOf(column) as string,
                })
              }
            >
              {t('screening.done_next', { station: stationLabel(nextOf(column) as string) })}
            </Button>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              className="min-h-11"
              onClick={() =>
                advance.mutate({ visitId: card.visitId as string, result: 'approved' })
              }
            >
              {t('screening.approve')}
            </Button>
            <Button variant="outline" className="min-h-11" onClick={() => setHolding(card)}>
              {t('screening.hold')}
            </Button>
          </div>
        </div>
      ) : null}
    </PatientCard>
  );

  const columns: { key: ColumnKey; label: string; cards: ScreeningCard[] }[] = [
    { key: 'not_arrived', label: t('screening.not_arrived'), cards: data.notArrived },
    ...data.columns.map((column) => ({
      key: column.stationCode,
      label: stationLabel(column.stationCode),
      cards: column.cards,
    })),
    { key: 'done', label: t('screening.done'), cards: data.done },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <dl className="flex flex-wrap gap-3">
          {stats.map((stat) => (
            <div key={stat.key} className="rounded-md border bg-card px-3 py-2">
              <dd className="font-mono text-xl font-semibold">{stat.n}</dd>
              <dt className="text-xs text-muted-foreground">{t(`screening.stats.${stat.key}`)}</dt>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center gap-2">
          {canFilter ? (
            <label className="flex items-center gap-2 text-sm">
              {t('screening.show')}
              <Select
                className="min-h-11 w-auto"
                value={mine ? 'mine' : 'all'}
                onChange={(e) => setMine(e.target.value === 'mine')}
              >
                <option value="all">{t('screening.all_stations')}</option>
                <option value="mine">{t('screening.my_queue')}</option>
              </Select>
            </label>
          ) : null}
          {canRun ? (
            <Button className="min-h-11" onClick={() => setWalkIn(true)}>
              {t('screening.walk_in')}
            </Button>
          ) : null}
        </div>
      </div>
      <ErrorAlert error={arrive.error ?? advance.error} />
      <div className="flex snap-x gap-3 overflow-x-auto pb-3">
        {columns
          .filter((column) => visible(column.key))
          .map((column) => (
            <section
              key={column.key}
              aria-label={column.label}
              className="w-72 shrink-0 snap-start space-y-2 rounded-lg bg-muted/50 p-2"
            >
              <header className="flex items-center justify-between px-1">
                <h2 className="text-sm font-semibold">{column.label}</h2>
                <span className="rounded-full bg-background px-2 font-mono text-xs">
                  {column.cards.length}
                </span>
              </header>
              {column.cards.length === 0 ? (
                <p className="px-1 py-2 text-xs text-muted-foreground">
                  {t('screening.empty_column')}
                </p>
              ) : null}
              {column.cards.map((card) => cardView(card, column.key))}
            </section>
          ))}
      </div>
      <p className="text-xs text-muted-foreground">{t('screening.hint')}</p>
      {walkIn ? (
        <WalkInDialog
          newPatientHref={can('patients.write') ? `/patients/new?roundId=${round.id}` : null}
          onClose={() => setWalkIn(false)}
          onPick={(patientId) =>
            arrive.mutate(patientId, {
              onSuccess: () => setWalkIn(false),
            })
          }
          busy={arrive.isPending}
          error={arrive.error}
        />
      ) : null}
      {holding?.visitId ? (
        <HoldDialog
          round={round}
          card={holding}
          visitId={holding.visitId}
          onClose={() => setHolding(null)}
          onDone={(next) => {
            publish(next);
            setHolding(null);
          }}
        />
      ) : null}
    </div>
  );
}

function PatientCard({
  card,
  busy,
  children,
}: {
  card: ScreeningCard;
  busy: boolean;
  children?: React.ReactNode;
}) {
  const { t, i18n } = useTranslation('rounds');
  const formatters = useFormatters();
  const holdReasons = useQuery(catalogQuery('hold_reason'));
  const patient = card.patient;
  const initials = patient.displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase();
  const reason = patient.holdReasonCode
    ? labelOf(
        holdReasons.data?.find((entry) => entry.code === patient.holdReasonCode)?.labels,
        i18n.language,
        patient.holdReasonCode,
      )
    : null;
  return (
    <article
      className={cn('space-y-2 rounded-md border bg-card p-3 shadow-xs', busy && 'opacity-70')}
    >
      <div className="flex items-center gap-2">
        <div
          aria-hidden="true"
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
        >
          {initials}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{patient.displayName}</p>
          <p className="text-xs text-muted-foreground">
            {t('screening.age', { years: patient.ageYears, months: patient.ageMonths % 12 })}
            {patient.cleftDiagnosis ? (
              <>
                {' · '}
                <span className="font-mono">{patient.cleftDiagnosis.code}</span>
              </>
            ) : null}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        {card.source === 'walk_in' ? (
          <FlagBadge tone="neutral">{t('screening.walk_in_flag')}</FlagBadge>
        ) : null}
        {patient.outOfTown ? (
          <FlagBadge tone="out_of_town">{t('setup.out_of_town')}</FlagBadge>
        ) : null}
        {card.result ? (
          <FlagBadge tone={card.result === 'approved' ? 'neutral' : 'overdue'}>
            {t(`screening.results.${card.result}`)}
          </FlagBadge>
        ) : null}
      </div>
      {card.arrivedAt && card.result === null ? (
        <p className="text-xs text-muted-foreground">
          {t('screening.arrived_at', { time: formatters.time(card.arrivedAt) })}
        </p>
      ) : null}
      {card.result === 'on_hold' && reason ? (
        <p className="text-xs text-muted-foreground">{reason}</p>
      ) : null}
      {children}
    </article>
  );
}

function WalkInDialog({
  newPatientHref,
  onClose,
  onPick,
  busy,
  error,
}: {
  /** Registration pre-filled with the round (organization and city); null without `patients.write`. */
  newPatientHref: string | null;
  onClose: () => void;
  onPick: (patientId: string) => void;
  busy: boolean;
  error: unknown;
}) {
  const { t } = useTranslation('rounds');
  const [q, setQ] = useState('');
  const search = useQuery(patientSearchQuery(useDeferredValue(q)));
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('screening.walk_in')}</DialogTitle>
          <DialogDescription>{t('screening.walk_in_hint')}</DialogDescription>
        </DialogHeader>
        <ErrorAlert error={error} />
        <Field label={t('setup.add_candidate')}>
          {(props) => (
            <Input
              {...props}
              type="search"
              autoFocus
              value={q}
              className="min-h-11"
              placeholder={t('setup.search_placeholder')}
              onChange={(event) => setQ(event.target.value)}
            />
          )}
        </Field>
        <ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
          {(search.data?.items ?? []).map((patient) => (
            <li key={patient.id} className="flex items-center justify-between gap-2 px-3 py-1">
              <span className="min-w-0 truncate text-sm">
                {patient.displayName}{' '}
                <span className="font-mono text-xs text-muted-foreground">{patient.mrn}</span>
              </span>
              <Button
                className="min-h-11"
                size="sm"
                disabled={busy}
                onClick={() => onPick(patient.id)}
              >
                {t('screening.arrived')}
              </Button>
            </li>
          ))}
        </ul>
        {newPatientHref ? (
          <Button asChild variant="outline" className="min-h-11">
            <Link to={newPatientHref}>{t('screening.register_new')}</Link>
          </Button>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

interface HoldValues {
  holdReasonCode: string;
  what: string;
  specialtyCode: string;
  dueDate: string;
  notes: string;
}

/** `nextStep.what` → `what`: the server nests the next step, the form is flat. */
const HOLD_FIELDS: Record<string, keyof HoldValues> = {
  holdReasonCode: 'holdReasonCode',
  'nextStep.what': 'what',
  'nextStep.specialtyCode': 'specialtyCode',
  'nextStep.dueDate': 'dueDate',
  notes: 'notes',
};

export function HoldDialog({
  round,
  card,
  visitId,
  onClose,
  onDone,
}: {
  round: Round;
  card: ScreeningCard;
  visitId: string;
  onClose: () => void;
  onDone: (board: ScreeningBoard) => void;
}) {
  const { t, i18n } = useTranslation('rounds');
  const reasons = useQuery(catalogQuery('hold_reason'));
  const specialtyList = useQuery(catalogQuery('specialty', round.organizationId));
  const form = useForm<HoldValues>({
    defaultValues: { holdReasonCode: '', what: '', specialtyCode: '', dueDate: '', notes: '' },
  });
  const submit = useMutation({
    mutationFn: (v: HoldValues) =>
      roundsApi.advance(visitId, {
        result: 'on_hold',
        holdReasonCode: v.holdReasonCode,
        nextStep: {
          what: v.what.trim(),
          specialtyCode: v.specialtyCode,
          ...(v.dueDate ? { dueDate: v.dueDate } : {}),
        },
        ...(v.notes.trim() ? { notes: v.notes.trim() } : {}),
      }),
    onSuccess: onDone,
    onError: (error) => {
      for (const [field, message] of Object.entries(fieldErrorsOf(error))) {
        const target = HOLD_FIELDS[field];
        if (target) form.setError(target, { type: 'server', message });
      }
    },
  });
  const errors = form.formState.errors;
  const required = t('form.required');

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('screening.hold_title', { name: card.patient.displayName })}</DialogTitle>
          <DialogDescription>{t('screening.hold_hint')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={form.handleSubmit((v) => submit.mutate(v))} className="grid gap-4">
          <ErrorAlert error={submit.error ?? reasons.error ?? specialtyList.error} />
          <Field label={t('screening.hold_reason')} error={errors.holdReasonCode?.message}>
            {(props) => (
              <Select
                {...props}
                className="min-h-11"
                {...form.register('holdReasonCode', { required })}
              >
                <option value="">{t('screening.choose')}</option>
                {activeEntries(reasons.data).map((entry) => (
                  <option key={entry.code} value={entry.code}>
                    {entry.code} · {labelOf(entry.labels, i18n.language, entry.code)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('screening.next_what')} error={errors.what?.message}>
            {(props) => (
              <Input {...props} className="min-h-11" {...form.register('what', { required })} />
            )}
          </Field>
          <Field label={t('screening.next_specialty')} error={errors.specialtyCode?.message}>
            {(props) => (
              <Select
                {...props}
                className="min-h-11"
                {...form.register('specialtyCode', { required })}
              >
                <option value="">{t('screening.choose')}</option>
                {activeEntries(specialtyList.data).map((entry) => (
                  <option key={entry.code} value={entry.code}>
                    {labelOf(entry.labels, i18n.language, entry.code)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('screening.next_due')} error={errors.dueDate?.message}>
            {(props) => (
              <Controller
                control={form.control}
                name="dueDate"
                render={({ field }) => (
                  <DatePicker
                    {...props}
                    mode="date"
                    clearable
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              />
            )}
          </Field>
          <Field label={t('screening.notes')} error={errors.notes?.message}>
            {(props) => <Textarea {...props} rows={2} {...form.register('notes')} />}
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common:actions.cancel')}
            </Button>
            <SubmitButton busy={submit.isPending} className="min-h-11">
              {t('screening.confirm_hold')}
            </SubmitButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
