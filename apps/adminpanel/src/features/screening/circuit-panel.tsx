/**
 * Circuit: a read-only guide station, always available like Supervisor. Scanning a card shows
 * every station of the patient in order: the ones they passed (green), the ones still missing
 * (red), the required ones left behind a station already passed (skipped: red, with a warning)
 * and the one that comes next. Nothing is saved or changed here.
 */
import { AlertTriangle, ArrowRight, Check, QrCode, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type { RoundStation } from '@mjolnir/schemas';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import type { ScreeningEntry } from './api';
import { unlockAudio } from './beep';
import { useStationLabel } from './station-hooks';

type CircuitState = 'covered' | 'skipped' | 'missing';

function circuitStates(
  stations: readonly RoundStation[],
  covered: readonly string[],
  current: string | null,
): { rows: { station: RoundStation; state: CircuitState }[]; next: RoundStation | null } {
  const lastCovered = stations.reduce(
    (last, s, index) => (covered.includes(s.code) ? index : last),
    -1,
  );
  const rows = stations.map((station, index) => {
    const state: CircuitState = covered.includes(station.code)
      ? 'covered'
      : station.kind === 'required' && index < lastCovered
        ? 'skipped'
        : 'missing';
    return { station, state };
  });
  // Next: a skipped station first, then where the patient was sent, then the first missing
  // required station, then any missing one.
  const next =
    rows.find((r) => r.state === 'skipped') ??
    rows.find((r) => r.state === 'missing' && r.station.code === current) ??
    rows.find((r) => r.state === 'missing' && r.station.kind === 'required') ??
    rows.find((r) => r.state === 'missing');
  return { rows, next: next?.station ?? null };
}

export function CircuitPanel({ entry }: { entry: ScreeningEntry }) {
  const { t } = useTranslation('screening');
  const navigate = useNavigate();
  const label = useStationLabel(entry.round);
  const { card } = entry;
  const stations = entry.round.stations.filter((s) => s.active);
  const { rows, next } = circuitStates(stations, card.coveredStations, card.stationCode);
  const skipped = rows.filter((r) => r.state === 'skipped').length;
  const missing = rows.filter((r) => r.state !== 'covered').length;

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">{t('circuit.title')}</h2>
      {next ? (
        <div className="rounded-lg border-2 border-amber-400 bg-amber-50 p-4 dark:bg-amber-950/30">
          <p className="text-sm text-muted-foreground">{t('circuit.go_to')}</p>
          <p className="flex items-center gap-2 text-2xl font-bold">
            <ArrowRight className="size-6" aria-hidden="true" />
            {label(next.code)}
          </p>
          <p className="mt-1 text-sm">{t('circuit.missing', { count: missing })}</p>
          {skipped > 0 ? (
            <p className="mt-1 flex items-center gap-1 font-semibold text-destructive">
              <AlertTriangle className="size-4" aria-hidden="true" />
              {t('circuit.skipped', { count: skipped })}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="rounded-lg border-2 border-emerald-600 p-4 text-lg font-semibold">
          {t('circuit.done')}
        </div>
      )}

      <ol className="space-y-2" aria-label={t('stations')}>
        {rows.map(({ station, state }, index) => {
          const isNext = next?.code === station.code;
          return (
            <li
              key={station.code}
              className={cn(
                'flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2',
                state === 'covered' && 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30',
                state === 'missing' && 'border-destructive/60 text-destructive',
                state === 'skipped' &&
                  'border-2 border-destructive bg-destructive/15 font-semibold text-destructive',
                isNext && 'ring-4 ring-amber-400',
              )}
            >
              <span className="w-6 text-right tabular-nums text-muted-foreground">{index + 1}</span>
              {state === 'covered' ? (
                <Check className="size-5 text-emerald-600" aria-hidden="true" />
              ) : state === 'skipped' ? (
                <AlertTriangle className="size-5" aria-hidden="true" />
              ) : (
                <X className="size-5" aria-hidden="true" />
              )}
              <span className="flex-1">
                {label(station.code)}
                {station.kind === 'optional' ? (
                  <span className="ml-2 text-xs text-muted-foreground">
                    {t('circuit.optional')}
                  </span>
                ) : null}
              </span>
              <span className="text-sm">
                {isNext ? `${t('circuit.next')} · ` : ''}
                {t(`circuit.state.${state}`)}
              </span>
            </li>
          );
        })}
      </ol>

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
    </div>
  );
}
