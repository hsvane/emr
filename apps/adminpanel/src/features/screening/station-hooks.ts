/** Station helpers of the Screening section (labels, the device station still valid). */
import { useTranslation } from 'react-i18next';

import type { Round } from '@mjolnir/schemas';

import { useAuth } from '@/features/auth/session';
import { labelOf } from '@/features/emr/api';

import { CIRCUIT, SUPERVISOR, useDeviceStation } from './device';

/** Label of the device's station (or of the Supervisor station). */
export function useStationLabel(round: Round | undefined) {
  const { t, i18n } = useTranslation('screening');
  return (code: string | null): string => {
    if (!code) return '';
    if (code === SUPERVISOR) return t('station.supervisor');
    if (code === CIRCUIT) return t('station.circuit');
    const station = round?.stations.find((s) => s.code === code);
    return station ? labelOf(station.labels, i18n.language, code) : code;
  };
}

/** The device's station if it is still valid for this round, else null. */
export function useValidStation(round: Round | undefined): string | null {
  const { can } = useAuth();
  const [station] = useDeviceStation(round?.id ?? null);
  if (!round || !station) return null;
  if (station === SUPERVISOR) return can('screening.supervise') ? SUPERVISOR : null;
  if (station === CIRCUIT) return CIRCUIT;
  return round.stations.some((s) => s.active && s.code === station) ? station : null;
}
