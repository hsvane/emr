/** "Choose your station": per device, in red until chosen (volunteers share users). */
import { useTranslation } from 'react-i18next';

import type { Round } from '@mjolnir/schemas';

import { Select } from '@/components/ui/input';
import { useAuth } from '@/features/auth/session';
import { cn } from '@/lib/utils';

import { CIRCUIT, SUPERVISOR, useDeviceStation } from './device';
import { useStationLabel } from './station-hooks';

export function StationPicker({ round, className }: { round: Round; className?: string }) {
  const { t } = useTranslation('screening');
  const { can } = useAuth();
  const [station, setStation] = useDeviceStation(round.id);
  const label = useStationLabel(round);
  const active = round.stations.filter((s) => s.active);
  const supervisor = can('screening.supervise');
  // A station removed from the round (or Supervisor without the permission) counts as unchosen.
  const valid =
    station !== null &&
    (station === CIRCUIT ||
      (station === SUPERVISOR && supervisor) ||
      active.some((s) => s.code === station));
  const value = valid ? station : '';

  return (
    <div
      className={cn(
        'space-y-1 rounded-lg border-2 p-3',
        valid ? 'border-border' : 'border-destructive bg-destructive/10',
        className,
      )}
    >
      <label
        htmlFor="screening-station"
        className={cn(
          'block text-sm font-semibold',
          valid ? 'text-muted-foreground' : 'text-base font-bold uppercase text-destructive',
        )}
      >
        {valid ? t('station.yours') : t('station.choose')}
      </label>
      <Select
        id="screening-station"
        className={cn('min-h-11 text-base', !valid && 'border-destructive')}
        value={value}
        onChange={(event) => setStation(event.target.value || null)}
      >
        <option value="">{t('station.placeholder')}</option>
        {supervisor ? <option value={SUPERVISOR}>{label(SUPERVISOR)}</option> : null}
        <option value={CIRCUIT}>{label(CIRCUIT)}</option>
        {active.map((s) => (
          <option key={s.code} value={s.code}>
            {label(s.code)}
          </option>
        ))}
      </Select>
      <p className="text-xs text-muted-foreground">{t('station.device_hint')}</p>
    </div>
  );
}
