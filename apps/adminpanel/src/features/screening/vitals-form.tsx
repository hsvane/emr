/**
 * Triage: several vital signs at once, recorded as observations of General & Nutrition
 * (`sectionSpecialty('vitals')`) tagged with the round. Empty fields are skipped.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { sectionSpecialty, type PatientChart } from '@mjolnir/schemas';

import { ErrorAlert, Field } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { chartKeys, observationsQuery } from '@/features/chart/api';
import { api } from '@/lib/api';
import { useFormatters } from '@/lib/format';
import { request } from '@/lib/request';

/** Same codes and units as the chart's observation dialog. */
const VITALS = [
  { code: 'weight', unit: 'kg' },
  { code: 'length', unit: 'cm' },
  { code: 'head_circumference', unit: 'cm' },
  { code: 'temperature', unit: '°C' },
  { code: 'heart_rate', unit: '/min' },
  { code: 'spo2', unit: '%' },
] as const;

export function VitalsForm({
  chart,
  roundId,
  onSaved,
}: {
  chart: PatientChart;
  roundId: string;
  onSaved?: () => void;
}) {
  const { t } = useTranslation('chart');
  const { t: ts } = useTranslation('screening');
  const fmt = useFormatters();
  const queryClient = useQueryClient();
  const id = chart.patient.id;
  const specialtyCode = sectionSpecialty('vitals') ?? 'general_nutrition';
  const canEdit = chart.editableSpecialties.includes(specialtyCode);
  const observations = useQuery(observationsQuery(id));
  const [values, setValues] = useState<Record<string, string>>({});
  const filled = VITALS.filter((v) => (values[v.code] ?? '').trim() !== '');

  const save = useMutation({
    mutationFn: async () => {
      for (const vital of filled) {
        await request(
          api.POST('/v1/patients/{id}/observations', {
            params: { path: { id } },
            body: {
              code: vital.code,
              value: (values[vital.code] ?? '').trim(),
              unit: vital.unit,
              specialtyCode,
              roundId,
            },
          }),
        );
      }
    },
    onSuccess: async () => {
      setValues({});
      await queryClient.invalidateQueries({ queryKey: chartKeys.all(id) });
      onSaved?.();
    },
  });

  const recent = (observations.data ?? []).filter((o) => o.roundId === roundId);

  return (
    <div className="space-y-4">
      {canEdit ? (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (filled.length > 0) save.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {VITALS.map((vital) => (
              <Field
                key={vital.code}
                label={`${t(`observation_codes.${vital.code}`)} (${vital.unit})`}
              >
                {(props) => (
                  <Input
                    {...props}
                    className="min-h-11 font-mono"
                    inputMode="decimal"
                    maxLength={64}
                    value={values[vital.code] ?? ''}
                    onChange={(e) => setValues((v) => ({ ...v, [vital.code]: e.target.value }))}
                  />
                )}
              </Field>
            ))}
          </div>
          <ErrorAlert error={save.error} />
          <div className="flex justify-end">
            <Button
              type="submit"
              className="min-h-11"
              disabled={filled.length === 0 || save.isPending}
            >
              {ts('section.save')}
            </Button>
          </div>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">{ts('section.view_only')}</p>
      )}
      {recent.length > 0 ? (
        <div className="overflow-x-auto">
          <h3 className="mb-1 text-sm font-semibold">{ts('section.recorded_this_round')}</h3>
          <table className="w-full text-sm">
            <tbody>
              {recent.map((o) => (
                <tr key={o.id} className="border-b last:border-0">
                  <td className="py-1.5 pr-3 font-mono text-xs">{fmt.date(o.effectiveAt)}</td>
                  <td className="py-1.5 pr-3">
                    {t(`observation_codes.${o.code}`, { defaultValue: o.code })}
                  </td>
                  <td className="py-1.5 font-mono">
                    {o.value} {o.unit ?? ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
