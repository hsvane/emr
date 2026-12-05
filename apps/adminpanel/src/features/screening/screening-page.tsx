/**
 * Screening section (plan/16 "Screening section"): the round's screening as a dashboard of every
 * patient × station, the device's station, QR scanning and adding patients with their card.
 */
import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, Circle, CircleDot, QrCode, UserPlus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';

import type { Round, ScreeningCard } from '@mjolnir/schemas';

import { ErrorAlert, PageHeader } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/session';
import { roundsQuery, screeningQuery } from '@/features/rounds/api';
import { todayIso, useFormatters } from '@/lib/format';
import { isApiError } from '@/lib/request';
import { cn } from '@/lib/utils';

import { AddPatientDialog } from './add-patient-dialog';
import { screeningApi } from './api';
import { unlockAudio } from './beep';
import { useDeviceRound } from './device';
import { QrScanner } from './qr-scanner';
import { useStationLabel, useValidStation } from './station-hooks';
import { StationPicker } from './station-picker';

/** Date a round's screening happens on: its screening day, else its first surgery day. */
const dayOf = (round: Round) => round.screeningDate ?? round.surgeryStartDate ?? '';

/**
 * The round to show: the one chosen on this device if still open, else today's screening, else
 * the next one ahead, else the most recent.
 */
function pickRound(rounds: Round[], stored: string | null): Round | undefined {
  const open = rounds.filter((round) => round.status !== 'closed');
  const kept = open.find((round) => round.id === stored);
  if (kept) return kept;
  const today = todayIso();
  const ahead = open
    .filter((round) => dayOf(round) >= today)
    .sort((a, b) => dayOf(a).localeCompare(dayOf(b)));
  if (ahead[0]) return ahead[0];
  return open.sort((a, b) => dayOf(b).localeCompare(dayOf(a)))[0];
}

export function ScreeningPage() {
  const { t } = useTranslation('screening');
  const rounds = useQuery(roundsQuery());
  const [stored, setStored] = useDeviceRound();
  const open = (rounds.data ?? []).filter((round) => round.status !== 'closed');
  const round = rounds.data ? pickRound(rounds.data, stored) : undefined;

  if (rounds.isPending) return <Skeleton className="h-80 w-full" />;
  if (rounds.isError) return <ErrorAlert error={rounds.error} />;

  return (
    <div className="space-y-4">
      <PageHeader title={t('title')} description={t('description')} />
      {open.length === 0 || !round ? (
        <Alert>
          <AlertDescription>{t('no_rounds')}</AlertDescription>
        </Alert>
      ) : (
        <>
          <label className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">{t('round')}</span>
            <Select
              className="min-h-11 w-auto max-w-full"
              value={round.id}
              onChange={(event) => setStored(event.target.value)}
            >
              {open.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {dayOf(item) ? ` · ${dayOf(item)}` : ''}
                </option>
              ))}
            </Select>
          </label>
          <RoundScreening key={round.id} round={round} />
        </>
      )}
    </div>
  );
}

function RoundScreening({ round }: { round: Round }) {
  const { t } = useTranslation('screening');
  const { can } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const station = useValidStation(round);
  const [scanning, setScanning] = useState(params.get('scan') === '1');
  const [adding, setAdding] = useState<string | null>(null);
  const [freeCard, setFreeCard] = useState<string | null>(null);
  const canRun = can('screening.run');

  // `?scan=1` (the "Scan next patient" button) opens the scanner once.
  useEffect(() => {
    if (params.get('scan') !== '1') return;
    const copy = new URLSearchParams(params);
    copy.delete('scan');
    setParams(copy, { replace: true });
  }, [params, setParams]);

  const lookup = useMutation({
    mutationFn: (code: string) => screeningApi.byCard(round.id, code),
    onSuccess: (entry) => {
      setScanning(false);
      void navigate(`/screening/${round.id}/patients/${entry.card.patient.id}`);
    },
    onError: (error, code) => {
      if (isApiError(error, 'card_not_found')) {
        setScanning(false);
        setFreeCard(code);
      }
    },
  });

  return (
    <div className="space-y-4">
      <StationPicker round={round} />
      {canRun ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <Button
            size="lg"
            className="min-h-14 text-base"
            disabled={!station}
            onClick={() => {
              unlockAudio();
              lookup.reset();
              setScanning(true);
            }}
          >
            <QrCode aria-hidden="true" />
            {t('scan.button')}
          </Button>
          <Button
            size="lg"
            variant="outline"
            className="min-h-14 text-base"
            onClick={() => setAdding('')}
          >
            <UserPlus aria-hidden="true" />
            {t('add.button')}
          </Button>
        </div>
      ) : null}

      <Dashboard round={round} station={station} />

      {scanning ? (
        <Dialog open onOpenChange={(next) => (next ? undefined : setScanning(false))}>
          <DialogContent className="max-h-[92dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{t('scan.title')}</DialogTitle>
              <DialogDescription>{t('scan.description')}</DialogDescription>
            </DialogHeader>
            {lookup.isError && !isApiError(lookup.error, 'card_not_found') ? (
              <ErrorAlert error={lookup.error} />
            ) : null}
            <QrScanner paused={lookup.isPending} onCode={(code) => lookup.mutate(code)} />
          </DialogContent>
        </Dialog>
      ) : null}

      {freeCard !== null ? (
        <Dialog open onOpenChange={(next) => (next ? undefined : setFreeCard(null))}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('free_card.title')}</DialogTitle>
              <DialogDescription>
                {t('free_card.description', { code: freeCard })}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" className="min-h-11" onClick={() => setFreeCard(null)}>
                {t('common:actions.cancel')}
              </Button>
              <Button
                className="min-h-11"
                onClick={() => {
                  setAdding(freeCard);
                  setFreeCard(null);
                }}
              >
                {t('free_card.link')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}

      {adding !== null ? (
        <AddPatientDialog round={round} initialCode={adding} onClose={() => setAdding(null)} />
      ) : null}
    </div>
  );
}

type CellState = 'covered' | 'here' | 'pending';

function cellState(card: ScreeningCard, code: string): CellState {
  if (card.coveredStations.includes(code)) return 'covered';
  if (card.visitId && card.stationCode === code) return 'here';
  return 'pending';
}

function Cell({ state, label }: { state: CellState; label: string }) {
  const { t } = useTranslation('screening');
  const Icon = state === 'covered' ? Check : state === 'here' ? CircleDot : Circle;
  return (
    <span
      title={`${label}: ${t(`cell.${state}`)}`}
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-full',
        state === 'covered' && 'bg-emerald-600 text-white',
        state === 'here' && 'bg-amber-400 text-black',
        state === 'pending' && 'text-muted-foreground',
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
      <span className="sr-only">
        {label}: {t(`cell.${state}`)}
      </span>
    </span>
  );
}

function Dashboard({ round, station }: { round: Round; station: string | null }) {
  const { t } = useTranslation('screening');
  const fmt = useFormatters();
  const navigate = useNavigate();
  const board = useQuery(screeningQuery(round.id));
  const label = useStationLabel(board.data?.round ?? round);
  const [q, setQ] = useState('');

  const rows = useMemo(() => {
    if (!board.data) return [];
    const all = [
      ...board.data.columns.flatMap((column) => column.cards),
      ...board.data.done,
      ...board.data.notArrived,
    ];
    const needle = q.trim().toLowerCase();
    return needle
      ? all.filter(
          (card) =>
            card.patient.displayName.toLowerCase().includes(needle) ||
            card.patient.mrn.toLowerCase().includes(needle) ||
            (card.cardCode ?? '').toLowerCase().includes(needle),
        )
      : all;
  }, [board.data, q]);

  if (board.isPending) return <Skeleton className="h-60 w-full" />;
  if (board.isError) return <ErrorAlert error={board.error} />;
  const stations = board.data.round.stations.filter((s) => s.active);
  const inProgress = board.data.columns.reduce((sum, column) => sum + column.cards.length, 0);
  const stats = [
    { key: 'not_arrived', n: board.data.notArrived.length },
    { key: 'in_progress', n: inProgress },
    { key: 'approved', n: board.data.done.filter((c) => c.result === 'approved').length },
    { key: 'on_hold', n: board.data.done.filter((c) => c.result === 'on_hold').length },
  ];
  const open = (card: ScreeningCard) =>
    void navigate(`/screening/${round.id}/patients/${card.patient.id}`);
  const status = (card: ScreeningCard) => {
    if (!card.visitId) return t('status.not_arrived');
    const missing = stations.filter((s) => !card.coveredStations.includes(s.code)).length;
    const progress =
      missing === 0
        ? t('status.all_covered')
        : card.result
          ? t('status.missing', { count: missing })
          : t('status.at', { station: label(card.stationCode) });
    return card.result ? `${t(`result.${card.result}`)} · ${progress}` : progress;
  };

  return (
    <section aria-labelledby="screening-dashboard" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="screening-dashboard" className="text-base font-semibold">
          {t('dashboard')}
        </h2>
        <dl className="flex flex-wrap gap-2">
          {stats.map((stat) => (
            <div key={stat.key} className="rounded-md border bg-card px-3 py-1.5">
              <dd className="font-mono text-lg font-semibold">{stat.n}</dd>
              <dt className="text-xs text-muted-foreground">{t(`stats.${stat.key}`)}</dt>
            </div>
          ))}
        </dl>
      </div>
      <Input
        type="search"
        className="min-h-11"
        aria-label={t('search')}
        placeholder={t('search')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">{t('empty')}</p> : null}

      {/* Phones: one card per patient with a chip per station. */}
      <ul className="space-y-2 md:hidden">
        {rows.map((card) => (
          <li key={card.patient.id}>
            <button
              type="button"
              onClick={() => open(card)}
              className={cn(
                'w-full space-y-2 rounded-md border bg-card p-3 text-left',
                station && cellState(card, station) === 'here' && 'border-amber-400',
              )}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate font-medium">{card.patient.displayName}</span>
                <span className="font-mono text-xs text-muted-foreground">
                  {card.cardCode ?? '—'}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">{status(card)}</p>
              <div className="flex flex-wrap gap-1">
                {stations.map((s) => (
                  <Cell key={s.code} state={cellState(card, s.code)} label={label(s.code)} />
                ))}
              </div>
            </button>
          </li>
        ))}
      </ul>

      {/* Larger screens: patient × station table. */}
      <div className="hidden overflow-x-auto rounded-lg border md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
              <th scope="col" className="px-3 py-2 font-medium">
                {t('col.patient')}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {t('col.card')}
              </th>
              {stations.map((s) => (
                <th
                  key={s.code}
                  scope="col"
                  className={cn(
                    'px-1 py-2 text-center font-medium',
                    s.code === station && 'text-foreground',
                  )}
                >
                  {label(s.code)}
                </th>
              ))}
              <th scope="col" className="px-3 py-2 font-medium">
                {t('col.status')}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((card) => (
              <tr
                key={card.patient.id}
                className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                onClick={() => open(card)}
              >
                <th scope="row" className="px-3 py-2 text-left font-normal">
                  <button
                    type="button"
                    className="font-medium text-primary underline-offset-2 hover:underline"
                    onClick={(event) => {
                      event.stopPropagation();
                      open(card);
                    }}
                  >
                    {card.patient.displayName}
                  </button>
                  <span className="block text-xs text-muted-foreground">
                    {t('age', {
                      years: card.patient.ageYears,
                      months: card.patient.ageMonths % 12,
                    })}
                    {card.arrivedAt ? ` · ${fmt.time(card.arrivedAt)}` : ''}
                  </span>
                </th>
                <td className="px-3 py-2 font-mono text-xs">{card.cardCode ?? '—'}</td>
                {stations.map((s) => (
                  <td key={s.code} className="px-1 py-2 text-center">
                    <Cell state={cellState(card, s.code)} label={label(s.code)} />
                  </td>
                ))}
                <td className="px-3 py-2 text-xs">{status(card)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">{t('legend')}</p>
    </section>
  );
}
