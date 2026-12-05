/**
 * "Other specialties": consults of a specialty without its own chart tab (e.g. a screening
 * station such as Dentistry). The specialist and the specialty are typed, the detail is a
 * translatable clinical note (`specialtyCode: 'other'`), and it shows in the timeline like any
 * other note.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { OTHER_SPECIALTY, type PatientChart } from '@mjolnir/schemas';

import { DatePicker } from '@/components/date-picker';
import { ErrorAlert, Field } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { useAuth } from '@/features/auth/session';
import { TranslatableText } from '@/features/translations/translatable-text';
import { todayIso, useFormatters } from '@/lib/format';

import { chartKeys, notesQuery, useAddNote, type ClinicalNote } from './api';
import { controlClass, FormDialog, Panel } from './shared';

/** The consult form; inline in the Screening section, in a dialog in the chart. */
export function OtherConsultForm({
  patientId,
  defaultSpecialty,
  roundId,
  onSaved,
  onCancel,
  inline,
}: {
  patientId: string;
  defaultSpecialty?: string;
  roundId?: string;
  onSaved?: () => void;
  onCancel?: () => void;
  inline?: boolean;
}) {
  const { t } = useTranslation('chart');
  const { me } = useAuth();
  const add = useAddNote(patientId);
  const [specialistName, setSpecialistName] = useState(me.user?.name ?? '');
  const [specialtyLabel, setSpecialtyLabel] = useState(defaultSpecialty ?? '');
  const [date, setDate] = useState(todayIso());
  const [body, setBody] = useState('');
  const ready = specialistName.trim() !== '' && specialtyLabel.trim() !== '' && body.trim() !== '';

  const submit = () =>
    ready &&
    add.mutate(
      {
        specialtyCode: OTHER_SPECIALTY,
        noteType: 'evaluation',
        specialistName: specialistName.trim(),
        specialtyLabel: specialtyLabel.trim(),
        body: body.trim(),
        ...(date ? { encounterDate: date } : {}),
        ...(roundId ? { roundId } : {}),
      },
      {
        onSuccess: () => {
          setBody('');
          onSaved?.();
        },
      },
    );

  const fields = (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`${t('other.specialist')} *`}>
          {(props) => (
            <Input
              {...props}
              className={controlClass}
              maxLength={200}
              value={specialistName}
              onChange={(event) => setSpecialistName(event.target.value)}
            />
          )}
        </Field>
        <Field label={`${t('other.specialty')} *`}>
          {(props) => (
            <Input
              {...props}
              className={controlClass}
              maxLength={200}
              value={specialtyLabel}
              onChange={(event) => setSpecialtyLabel(event.target.value)}
            />
          )}
        </Field>
      </div>
      <Field label={t('encounter_date')}>
        {(props) => <DatePicker id={props.id} mode="date" value={date} onChange={setDate} />}
      </Field>
      <Field label={`${t('other.detail')} *`}>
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
    </>
  );

  if (!inline) {
    return (
      <FormDialog
        open
        onOpenChange={(open) => (open ? undefined : onCancel?.())}
        title={t('other.new')}
        onSubmit={submit}
        busy={add.isPending}
        error={add.error}
      >
        {fields}
      </FormDialog>
    );
  }
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {fields}
      <ErrorAlert error={add.error} />
      <div className="flex justify-end">
        <Button type="submit" className="min-h-11" disabled={!ready || add.isPending}>
          {t('save')}
        </Button>
      </div>
    </form>
  );
}

export function OtherSpecialtiesTab({
  chart,
  translate,
}: {
  chart: PatientChart;
  /** Viewer language to request translated notes in, or `''` when translation is off. */
  translate: string;
}) {
  const { t } = useTranslation('chart');
  const fmt = useFormatters();
  const queryClient = useQueryClient();
  const id = chart.patient.id;
  const notes = useQuery(notesQuery(id, translate));
  const [open, setOpen] = useState(false);
  const canEdit = chart.editableSpecialties.includes(OTHER_SPECIALTY);
  const own = (notes.data ?? []).filter((n: ClinicalNote) => n.specialtyCode === OTHER_SPECIALTY);

  return (
    <div className="space-y-4">
      <Panel
        id="h-spec-other"
        title={t('tab_other')}
        actions={
          canEdit ? (
            <Button size="sm" className="min-h-11 md:min-h-8" onClick={() => setOpen(true)}>
              {t('other.new')}
            </Button>
          ) : null
        }
      >
        <p className="text-sm text-muted-foreground">{t('other.hint')}</p>
        {notes.isPending ? (
          <p className="text-sm text-muted-foreground">{t('loading')}</p>
        ) : own.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('other.empty')}</p>
        ) : (
          <div className="space-y-3">
            {own.map((note) => (
              <article key={note.id} className="space-y-1 rounded-md border p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold">
                    {note.specialtyLabel ?? t('tab_other')}
                    {note.specialistName ? (
                      <span className="font-normal text-muted-foreground">
                        {' · '}
                        {note.specialistName}
                      </span>
                    ) : null}
                  </h3>
                  <span className="text-xs text-muted-foreground">
                    {fmt.wall.date(note.encounterDate)}
                    {note.authorName
                      ? ` · ${t('other.recorded_by', { name: note.authorName })}`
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
      {open ? (
        <OtherConsultForm
          patientId={id}
          onSaved={() => setOpen(false)}
          onCancel={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}
