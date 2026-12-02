/** Studies tab: files, web links and physical studies of the patient. */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { PatientChart } from '@mjolnir/schemas';

import { DatePicker } from '@/components/date-picker';
import { Field } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { uploadFile } from '@/features/files/api';
import { todayIso, useFormatters } from '@/lib/format';

import { studiesQuery, useAddStudy, useDeleteStudy } from './api';
import { controlClass, FormDialog, Panel, useCatalog } from './shared';

type Kind = 'file' | 'link' | 'physical';

function StudyDialog({
  open,
  onOpenChange,
  chart,
  kind,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chart: PatientChart;
  kind: Kind;
}) {
  const { t } = useTranslation('chart');
  const add = useAddStudy(chart.patient.id);
  const types = useCatalog('study_type', chart.patient.organizationId);
  const specialty = useCatalog('specialty', chart.patient.organizationId);
  const editable = specialty.entries.filter((e) => chart.editableSpecialties.includes(e.code));
  const [studyType, setStudyType] = useState('');
  const [specialtyCode, setSpecialtyCode] = useState('');
  const [date, setDate] = useState(todayIso());
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [where, setWhere] = useState('');
  const [notes, setNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);

  const code = specialtyCode || editable[0]?.code || '';
  const ready =
    studyType !== '' &&
    code !== '' &&
    (kind === 'file' ? file !== null : kind === 'link' ? url.trim() !== '' : where.trim() !== '');

  const submit = async () => {
    if (!ready) return;
    setUploadError(null);
    try {
      let fileId: string | undefined;
      if (kind === 'file' && file) {
        setUploading(true);
        fileId = (await uploadFile(file)).id;
      }
      add.mutate(
        {
          kind,
          studyType,
          specialtyCode: code,
          studyDate: date,
          ...(fileId ? { fileId } : {}),
          ...(kind === 'link' ? { url: url.trim() } : {}),
          ...(kind === 'physical' ? { physicalLocation: where.trim() } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        },
        { onSuccess: () => onOpenChange(false) },
      );
    } catch (error) {
      setUploadError(error);
    } finally {
      setUploading(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          add.reset();
          setFile(null);
          setUrl('');
          setWhere('');
          setNotes('');
          setUploadError(null);
        }
        onOpenChange(next);
      }}
      title={t(`study_add_${kind}`)}
      onSubmit={() => void submit()}
      busy={add.isPending || uploading}
      error={uploadError ?? add.error}
    >
      <Field label={t('study_type')}>
        {(props) => (
          <Select
            {...props}
            className={controlClass}
            value={studyType}
            onChange={(event) => setStudyType(event.target.value)}
          >
            <option value="">{t('choose')}</option>
            {types.entries.map((entry) => (
              <option key={entry.code} value={entry.code}>
                {types.label(entry.code)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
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
        <Field label={t('study_date')}>
          {(props) => <DatePicker id={props.id} mode="date" value={date} onChange={setDate} />}
        </Field>
      </div>
      {kind === 'file' ? (
        <Field label={t('study_file')}>
          {(props) => (
            <Input
              {...props}
              type="file"
              className={controlClass}
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          )}
        </Field>
      ) : null}
      {kind === 'link' ? (
        <Field label={t('study_url')}>
          {(props) => (
            <Input
              {...props}
              type="url"
              className={controlClass}
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
          )}
        </Field>
      ) : null}
      {kind === 'physical' ? (
        <Field label={t('study_location')}>
          {(props) => (
            <Input
              {...props}
              className={controlClass}
              maxLength={300}
              value={where}
              onChange={(event) => setWhere(event.target.value)}
            />
          )}
        </Field>
      ) : null}
      <Field label={t('notes')}>
        {(props) => (
          <Textarea {...props} value={notes} onChange={(event) => setNotes(event.target.value)} />
        )}
      </Field>
    </FormDialog>
  );
}

export function StudiesTab({ chart }: { chart: PatientChart }) {
  const { t } = useTranslation('chart');
  const fmt = useFormatters();
  const id = chart.patient.id;
  const studies = useQuery(studiesQuery(id));
  const remove = useDeleteStudy(id);
  const types = useCatalog('study_type', chart.patient.organizationId);
  const specialty = useCatalog('specialty', chart.patient.organizationId);
  const [adding, setAdding] = useState<Kind | null>(null);
  const [lastKind, setLastKind] = useState<Kind>('file');
  const canAdd = chart.editableSpecialties.length > 0;

  const open = (kind: Kind) => {
    setLastKind(kind);
    setAdding(kind);
  };

  return (
    <Panel
      id="h-studies"
      title={t('tab_studies')}
      actions={
        canAdd ? (
          <>
            {(['file', 'link', 'physical'] as const).map((kind) => (
              <Button
                key={kind}
                size="sm"
                variant="outline"
                className="min-h-11 md:min-h-8"
                onClick={() => open(kind)}
              >
                {t(`study_add_${kind}`)}
              </Button>
            ))}
          </>
        ) : null
      }
    >
      {studies.isPending ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : studies.data && studies.data.length > 0 ? (
        <ul className="divide-y">
          {studies.data.map((study) => {
            const href = study.kind === 'file' ? study.fileUrl : study.url;
            return (
              <li key={study.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-semibold uppercase">
                  {t(`study_kind.${study.kind}`)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{types.label(study.studyType)}</p>
                  <p className="text-xs text-muted-foreground">
                    {fmt.wall.date(study.studyDate)} · {specialty.label(study.specialtyCode)}
                    {study.physicalLocation ? ` · ${study.physicalLocation}` : ''}
                    {study.notes ? ` · ${study.notes}` : ''}
                  </p>
                </div>
                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center text-primary underline md:min-h-0"
                  >
                    {study.kind === 'file' ? t('open') : t('open_link')}
                  </a>
                ) : (
                  <span className="text-xs text-muted-foreground">{t('physical_only')}</span>
                )}
                {chart.editableSpecialties.includes(study.specialtyCode) ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="min-h-11 md:min-h-8"
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(study.id)}
                  >
                    {t('delete')}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t('studies_empty')}</p>
      )}
      <StudyDialog
        key={lastKind}
        open={adding !== null}
        onOpenChange={(next) => !next && setAdding(null)}
        chart={chart}
        kind={lastKind}
      />
    </Panel>
  );
}
