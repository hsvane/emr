import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import type { CatalogName } from '@mjolnir/schemas';

import { activeEntries, catalogLabels, catalogQuery } from '@/features/emr/api';

/** A coded catalog with its entries and a `label(code)` in the active language. */
export function useCatalog(catalog: CatalogName, organizationId?: string) {
  const { i18n } = useTranslation();
  const query = useQuery(catalogQuery(catalog, organizationId));
  return useMemo(() => {
    const labels = catalogLabels(query.data, i18n.language);
    return {
      entries: query.data ?? [],
      /** Entries to offer as choices: active ones plus the retired codes in `keep`. */
      choices: (keep?: readonly string[]) => activeEntries(query.data, keep),
      label: (code: string) => labels.get(code) ?? code,
    };
  }, [query.data, i18n.language]);
}

/** `12 y`, `8 mo`: the age of a patient summary. */
export function useAgeText() {
  const { t } = useTranslation('surgery');
  return (patient: { ageYears: number; ageMonths: number }) =>
    patient.ageYears >= 2
      ? t('age_years', { count: patient.ageYears })
      : t('age_months', { count: patient.ageYears * 12 + patient.ageMonths });
}

/** Wall-clock `HH:mm` printed with the tenant's time format. */
export function clockOf(print: (value: string) => string, time: string | null | undefined): string {
  return time ? print(`2000-01-01T${time}`) : '';
}
