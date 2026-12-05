/** Prescriptions tab: what the program prescribed (no dispensing control). */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { PatientChart } from '@mjolnir/schemas';

import { DatePicker } from '@/components/date-picker';
import { Field } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { todayIso, useFormatters } from '@/lib/format';

import { prescriptionsQuery, useAddPrescription, useEndPrescription } from './api';
import { controlClass, FormDialog, Panel, useCatalog } from './shared';

function PrescriptionDialog({
  open,
  onOpenChange,
  chart,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chart: PatientChart;
}) {
  const { t } = useTranslation('chart');
  const add = useAddPrescription(chart.patient.id);
  const specialty = useCatalog('specialty', chart.patient.organizationId);
  const editable = specialty.entries.filter((e) => chart.editableSpecialties.includes(e.code));
  const [specialtyCode, setSpecialtyCode] = useState('');
  const [medication, setMedication] = useState('');
  const [dose, setDose] = useState('');
  const [duration, setDuration] = useState('');
  const [date, setDate] = useState(todayIso());
  const [notes, setNotes] = useState('');
  const code = specialtyCode || editable[0]?.code || '';

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        if (next) add.reset();
        onOpenChange(next);
      }}
      title={t('rx_new')}
      description={t('rx_hint')}
      onSubmit={() =>
        medication.trim() !== '' &&
        dose.trim() !== '' &&
        code !== '' &&
        add.mutate(
          {
            specialtyCode: code,
            medication: medication.trim(),
            dose: dose.trim(),
            prescribedOn: date,
            ...(duration.trim() ? { duration: duration.trim() } : {}),
            ...(notes.trim() ? { notes: notes.trim() } : {}),
          },
          {
            onSuccess: () => {
              setMedication('');
              setDose('');
              setDuration('');
              setNotes('');
              onOpenChange(false);
            },
          },
        )
      }
      busy={add.isPending}
      error={add.error}
    >
      <Field label={t('rx_medication')}>
        {(props) => (
          <Input
            {...props}
            className={controlClass}
            maxLength={200}
            value={medication}
            onChange={(event) => setMedication(event.target.value)}
          />
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('rx_dose')}>
          {(props) => (
            <Input
              {...props}
              className={controlClass}
              maxLength={200}
              value={dose}
              onChange={(event) => setDose(event.target.value)}
            />
          )}
        </Field>
        <Field label={t('rx_duration')}>
          {(props) => (
            <Input
              {...props}
              className={controlClass}
              maxLength={100}
              value={duration}
              onChange={(event) => setDuration(event.target.value)}
            />
          )}
        </Field>
        <Field label={t('step_specialty')}>
          {(props) => (
            <Select
              {...props}
              className={controlClass}
              value={code}
              onChange={(event) => setSpecialtyCode(event.target.value)}
            >
              {editable.map((entry) => (
                <option key={entry.code} value={entry.code}>
                  {specialty.label(entry.code)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('col_date')}>
          {(props) => <DatePicker id={props.id} mode="date" value={date} onChange={setDate} />}
        </Field>
      </div>
      <Field label={t('notes')}>
        {(props) => (
          <Textarea {...props} value={notes} onChange={(event) => setNotes(event.target.value)} />
        )}
      </Field>
    </FormDialog>
  );
}

export function PrescriptionsTab({ chart }: { chart: PatientChart }) {
  const { t } = useTranslation('chart');
  const fmt = useFormatters();
  const id = chart.patient.id;
  const list = useQuery(prescriptionsQuery(id));
  const end = useEndPrescription(id);
  const specialty = useCatalog('specialty', chart.patient.organizationId);
  const [open, setOpen] = useState(false);
  const canAdd = chart.editableSpecialties.length > 0;

  return (
    <Panel
      id="h-rx"
      title={t('tab_prescriptions')}
      actions={
        canAdd ? (
          <Button size="sm" className="min-h-11 md:min-h-8" onClick={() => setOpen(true)}>
            {t('rx_new')}
          </Button>
        ) : null
      }
    >
      <p className="text-xs text-muted-foreground">{t('rx_hint')}</p>
      {list.isPending ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : list.data && list.data.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                {[
                  'col_date',
                  'rx_medication',
                  'rx_dose',
                  'rx_duration',
                  'rx_prescriber',
                  'col_status',
                ].map((key) => (
                  <th key={key} scope="col" className="py-1 pr-3 font-medium whitespace-nowrap">
                    {t(key)}
                  </th>
                ))}
                <th scope="col" className="py-1" />
              </tr>
            </thead>
            <tbody>
              {list.data.map((rx) => (
                <tr key={rx.id} className="border-b align-top last:border-0">
                  <td className="py-1.5 pr-3 font-mono text-xs">
                    {fmt.wall.date(rx.prescribedOn)}
                  </td>
                  <td className="py-1.5 pr-3 font-medium">{rx.medication}</td>
                  <td className="py-1.5 pr-3">{rx.dose}</td>
                  <td className="py-1.5 pr-3">{rx.duration ?? ''}</td>
                  <td className="py-1.5 pr-3">
                    {[rx.prescriberName, specialty.label(rx.specialtyCode)]
                      .filter(Boolean)
                      .join(' · ')}
                  </td>
                  <td className="py-1.5 pr-3">{t(`rx_status.${rx.status}`)}</td>
                  <td className="py-1.5">
                    {rx.status === 'active' &&
                    chart.editableSpecialties.includes(rx.specialtyCode) ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="min-h-11 md:min-h-8"
                        disabled={end.isPending}
                        onClick={() => end.mutate(rx.id)}
                      >
                        {t('rx_end')}
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('rx_empty')}</p>
      )}
      <PrescriptionDialog open={open} onOpenChange={setOpen} chart={chart} />
    </Panel>
  );
}
