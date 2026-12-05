/** A specialty tab: its notes and observations. Everyone reads; only its specialists edit. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { NOTE_TYPES, type PatientChart } from '@mjolnir/schemas';

import { DatePicker } from '@/components/date-picker';
import { Field } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { TranslatableText } from '@/features/translations/translatable-text';
import { todayIso, useFormatters } from '@/lib/format';

import {
  chartKeys,
  notesQuery,
  observationsQuery,
  useAddNote,
  useAddObservation,
  type ClinicalNote,
} from './api';
import { controlClass, FormDialog, Panel } from './shared';

const OBSERVATIONS = [
  { code: 'weight', unit: 'kg' },
  { code: 'length', unit: 'cm' },
  { code: 'head_circumference', unit: 'cm' },
  { code: 'temperature', unit: '°C' },
  { code: 'heart_rate', unit: '/min' },
  { code: 'spo2', unit: '%' },
] as const;

function NoteDialog({
  open,
  onOpenChange,
  patientId,
  specialtyCode,
  roundId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientId: string;
  specialtyCode: string;
  roundId?: string;
  onSaved?: () => void;
}) {
  const { t } = useTranslation('chart');
  const add = useAddNote(patientId);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [specialist, setSpecialist] = useState('');
  // Screening: a consult is an evaluation, and the professional is named (shared volunteer user).
  const screening = roundId !== undefined;
  const [noteType, setNoteType] = useState<(typeof NOTE_TYPES)[number]>(
    screening ? 'evaluation' : 'progress',
  );
  const [date, setDate] = useState(todayIso());
  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        if (next) add.reset();
        onOpenChange(next);
      }}
      title={t('note_new')}
      onSubmit={() =>
        body.trim() !== '' &&
        (!screening || specialist.trim() !== '') &&
        add.mutate(
          {
            specialtyCode,
            noteType,
            body: body.trim(),
            ...(specialist.trim() ? { specialistName: specialist.trim() } : {}),
            ...(title.trim() ? { title: title.trim() } : {}),
            ...(date ? { encounterDate: date } : {}),
            ...(roundId ? { roundId } : {}),
          },
          {
            onSuccess: () => {
              setTitle('');
              setBody('');
              setSpecialist('');
              onOpenChange(false);
              onSaved?.();
            },
          },
        )
      }
      busy={add.isPending}
      error={add.error}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('note_type')}>
          {(props) => (
            <Select
              {...props}
              className={controlClass}
              value={noteType}
              onChange={(event) => setNoteType(event.target.value as (typeof NOTE_TYPES)[number])}
            >
              {NOTE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`note_types.${type}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('encounter_date')}>
          {(props) => <DatePicker id={props.id} mode="date" value={date} onChange={setDate} />}
        </Field>
      </div>
      <Field label={t('note_specialist')}>
        {(props) => (
          <Input
            {...props}
            className={controlClass}
            maxLength={200}
            required={screening}
            autoComplete="name"
            value={specialist}
            onChange={(event) => setSpecialist(event.target.value)}
          />
        )}
      </Field>
      <Field label={t('note_title')}>
        {(props) => (
          <Input
            {...props}
            className={controlClass}
            maxLength={200}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        )}
      </Field>
      <Field label={t('note_body')}>
        {(props) => (
          <Textarea
            {...props}
            rows={6}
            maxLength={20000}
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
        )}
      </Field>
    </FormDialog>
  );
}

function ObservationDialog({
  open,
  onOpenChange,
  patientId,
  specialtyCode,
  roundId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientId: string;
  specialtyCode: string;
  roundId?: string;
  onSaved?: () => void;
}) {
  const { t } = useTranslation('chart');
  const add = useAddObservation(patientId);
  const [code, setCode] = useState<string>(OBSERVATIONS[0].code);
  const [value, setValue] = useState('');
  const unit = OBSERVATIONS.find((o) => o.code === code)?.unit ?? '';
  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        if (next) add.reset();
        onOpenChange(next);
      }}
      title={t('observation_new')}
      onSubmit={() =>
        value.trim() !== '' &&
        add.mutate(
          { code, value: value.trim(), unit, specialtyCode, ...(roundId ? { roundId } : {}) },
          {
            onSuccess: () => {
              setValue('');
              onOpenChange(false);
              onSaved?.();
            },
          },
        )
      }
      busy={add.isPending}
      error={add.error}
    >
      <Field label={t('observation_code')}>
        {(props) => (
          <Select
            {...props}
            className={controlClass}
            value={code}
            onChange={(event) => setCode(event.target.value)}
          >
            {OBSERVATIONS.map((o) => (
              <option key={o.code} value={o.code}>
                {t(`observation_codes.${o.code}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={`${t('observation_value')} (${unit})`}>
        {(props) => (
          <Input
            {...props}
            className={controlClass}
            inputMode="decimal"
            maxLength={64}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        )}
      </Field>
    </FormDialog>
  );
}

export function SpecialtyTab({
  chart,
  specialtyCode,
  label,
  translate,
  roundId,
  onSaved,
  autoOpenNote = false,
}: {
  chart: PatientChart;
  specialtyCode: string;
  label: string;
  /** Screening section: open "New note" right away (the station's consult). */
  autoOpenNote?: boolean;
  /** Viewer language to request translated notes in, or `''` when translation is off. */
  translate: string;
  /** Screening section: records are tagged with the round and `onSaved` covers the station. */
  roundId?: string;
  onSaved?: () => void;
}) {
  const { t } = useTranslation('chart');
  const fmt = useFormatters();
  const queryClient = useQueryClient();
  const id = chart.patient.id;
  const notes = useQuery(notesQuery(id, translate));
  const observations = useQuery(observationsQuery(id));
  const canEdit = chart.editableSpecialties.includes(specialtyCode);
  const [noteOpen, setNoteOpen] = useState(autoOpenNote && canEdit);
  const [observationOpen, setObservationOpen] = useState(false);

  const own = (notes.data ?? []).filter((n: ClinicalNote) => n.specialtyCode === specialtyCode);
  const measures = (observations.data ?? []).filter((o) => o.specialtyCode === specialtyCode);
  const stepsHere = chart.openNextSteps.filter((s) => s.specialtyCode === specialtyCode);

  return (
    <div className="space-y-4">
      <Panel
        id={`h-spec-${specialtyCode}`}
        title={label}
        actions={
          canEdit ? (
            <Button size="sm" className="min-h-11 md:min-h-8" onClick={() => setNoteOpen(true)}>
              {t('note_new_for', { specialty: label })}
            </Button>
          ) : (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
              {t('view_only', { specialty: label })}
            </span>
          )
        }
      >
        {notes.isPending ? (
          <p className="text-sm text-muted-foreground">{t('loading')}</p>
        ) : own.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('notes_empty', { specialty: label })}</p>
        ) : (
          <div className="space-y-3">
            {own.map((note) => (
              <article key={note.id} className="space-y-1 rounded-md border p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold">
                    {note.title ?? t(`note_types.${note.noteType}`)}
                  </h3>
                  <span className="text-xs text-muted-foreground">
                    {fmt.wall.date(note.encounterDate)}
                    {(note.specialistName ?? note.authorName)
                      ? ` · ${note.specialistName ?? note.authorName}`
                      : ''}
                  </span>
                </div>
                <TranslatableText
                  value={note.body}
                  locale={note.bodyLocale}
                  entity={{ entityType: 'clinical_note', entityId: note.id, field: 'body' }}
                  onChanged={() =>
                    void queryClient.invalidateQueries({ queryKey: chartKeys.notes(id, translate) })
                  }
                />
              </article>
            ))}
          </div>
        )}
      </Panel>

      <Panel
        id={`h-obs-${specialtyCode}`}
        title={t('observations_title')}
        actions={
          canEdit ? (
            <Button
              size="sm"
              variant="outline"
              className="min-h-11 md:min-h-8"
              onClick={() => setObservationOpen(true)}
            >
              {t('observation_new')}
            </Button>
          ) : null
        }
      >
        {measures.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('observations_empty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th scope="col" className="py-1 pr-3 font-medium">
                    {t('col_date')}
                  </th>
                  <th scope="col" className="py-1 pr-3 font-medium">
                    {t('observation_code')}
                  </th>
                  <th scope="col" className="py-1 font-medium">
                    {t('observation_value')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {measures.map((o) => (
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
        )}
      </Panel>

      <Panel id={`h-next-${specialtyCode}`} title={t('specialty_next_steps')}>
        {stepsHere.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('none')}</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {stepsHere.map((s) => (
              <li key={s.id}>
                {s.what}
                {s.dueDate ? ` · ${fmt.wall.date(s.dueDate)}` : ''}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {canEdit ? (
        <>
          <NoteDialog
            open={noteOpen}
            onOpenChange={setNoteOpen}
            patientId={id}
            specialtyCode={specialtyCode}
            {...(roundId ? { roundId } : {})}
            {...(onSaved ? { onSaved } : {})}
          />
          <ObservationDialog
            open={observationOpen}
            onOpenChange={setObservationOpen}
            patientId={id}
            specialtyCode={specialtyCode}
            {...(roundId ? { roundId } : {})}
            {...(onSaved ? { onSaved } : {})}
          />
        </>
      ) : null}
    </div>
  );
}
