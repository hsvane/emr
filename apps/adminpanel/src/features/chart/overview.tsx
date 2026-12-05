/** Overview tab: treatment path, candidacy, next steps, rounds, timeline and soft suggestions. */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  CANDIDACY_STATUSES,
  canTransition,
  type CandidacyStatus,
  type PatientChart,
} from '@mjolnir/schemas';
import { TIMELINE_KINDS } from '@mjolnir/schemas';

import { Field } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useAuth } from '@/features/auth/session';
import { labelOf } from '@/features/emr/api';
import { StatusBadge } from '@/features/emr/status-badge';
import { useFormatters } from '@/lib/format';
import { isApiError } from '@/lib/request';
import { cn } from '@/lib/utils';

import {
  candidacyHistoryQuery,
  protocolQuery,
  timelineQuery,
  useChangeCandidacy,
  useCreateStep,
  useUpdateStep,
} from './api';
import { emptyStep, NextStepFields, stepBody, stepValid, type StepDraft } from './next-step-form';
import { controlClass, FormDialog, Panel, useCatalog } from './shared';

const STATE_CLASSES: Record<string, string> = {
  done: 'bg-[#ddf1e4] text-[#1c5e35]',
  due: 'bg-[#dcecf3] text-[#0b5e7e]',
  overdue: 'bg-[#f9dcdc] text-[#a4161a]',
  upcoming: 'bg-[#fff1cc] text-[#5c4300]',
  future: 'bg-[#e9edf0] text-[#3a4a56]',
};

function TreatmentPath({
  patientId,
  organizationId,
}: {
  patientId: string;
  organizationId: string;
}) {
  const { t, i18n } = useTranslation('chart');
  const path = useQuery(protocolQuery(patientId));
  const specialty = useCatalog('specialty', organizationId);
  return (
    <Panel id="h-path" title={t('path_title')}>
      <p className="text-xs text-muted-foreground">{t('path_hint')}</p>
      {path.isPending ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : path.data && path.data.steps.length > 0 ? (
        <ol className="space-y-1.5">
          {path.data.steps.map(({ step, state }) => (
            <li
              key={step.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2 text-sm"
            >
              <span
                className={cn(
                  'inline-flex min-w-20 justify-center rounded-full px-2 py-0.5 text-xs font-semibold',
                  STATE_CLASSES[state],
                )}
              >
                {t(`path_state.${state}`)}
              </span>
              <span className="font-medium">
                {labelOf(step.labels, i18n.language, step.stepCode)}
              </span>
              <span className="text-xs text-muted-foreground">
                {specialty.label(step.specialtyCode)} ·{' '}
                {t('path_window', { from: step.ageFromMonths, to: step.ageToMonths })}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted-foreground">{t('path_empty')}</p>
      )}
    </Panel>
  );
}

function Candidacy({ chart, canWrite }: { chart: PatientChart; canWrite: boolean }) {
  const { t } = useTranslation('chart');
  const fmt = useFormatters();
  const { patient } = chart;
  const history = useQuery(candidacyHistoryQuery(patient.id));
  const hold = useCatalog('hold_reason', patient.organizationId);
  const change = useChangeCandidacy(patient.id);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<CandidacyStatus | ''>('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [step, setStep] = useState<StepDraft>(emptyStep());

  const options = CANDIDACY_STATUSES.filter((s) => canTransition(patient.candidacyStatus, s));
  const holding = status === 'on_hold';
  const valid = status !== '' && (!holding || (reason !== '' && stepValid(step)));
  const submit = () => {
    if (status === '' || !valid) return;
    change.mutate(
      {
        status,
        ...(holding ? { holdReasonCode: reason, nextStep: stepBody(step) } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      },
      { onSuccess: () => setOpen(false) },
    );
  };
  const stepRequired = isApiError(change.error, 'next_step_required');

  return (
    <Panel
      id="h-cand"
      title={t('candidacy_title')}
      actions={
        canWrite && options.length > 0 ? (
          <Button
            size="sm"
            className="min-h-11 md:min-h-8"
            onClick={() => {
              change.reset();
              setStatus('');
              setReason('');
              setNotes('');
              setStep(emptyStep());
              setOpen(true);
            }}
          >
            {t('candidacy_change')}
          </Button>
        ) : null
      }
    >
      <ol className="flex flex-wrap items-center gap-2 text-sm">
        {CANDIDACY_STATUSES.map((s, index) => (
          <li key={s} className="flex items-center gap-2">
            {index > 0 ? <span aria-hidden="true">→</span> : null}
            <span className={cn(s === patient.candidacyStatus ? 'opacity-100' : 'opacity-50')}>
              <StatusBadge status={s} />
            </span>
          </li>
        ))}
      </ol>
      {history.data && history.data.length > 0 ? (
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {history.data.slice(0, 5).map((event) => (
            <li key={event.id}>
              {fmt.date(event.changedAt)} · {t(`emr_status.${event.status}`, { ns: 'common' })}
              {event.holdReasonCode ? ` · ${hold.label(event.holdReasonCode)}` : ''}
              {event.changedByName ? ` · ${event.changedByName}` : ''}
            </li>
          ))}
        </ul>
      ) : null}
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('candidacy_change')}
        description={t('candidacy_hint')}
        onSubmit={submit}
        busy={change.isPending}
        error={stepRequired ? null : change.error}
      >
        <Field label={t('candidacy_new_status')}>
          {(props) => (
            <Select
              {...props}
              className={controlClass}
              value={status}
              onChange={(event) => setStatus(event.target.value as CandidacyStatus | '')}
            >
              <option value="">{t('choose')}</option>
              {options.map((s) => (
                <option key={s} value={s}>
                  {t(`emr_status.${s}`, { ns: 'common' })}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {holding ? (
          <>
            <Field label={t('hold_reason')} hint={t('hold_reason_hint')}>
              {(props) => (
                <Select
                  {...props}
                  className={controlClass}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                >
                  <option value="">{t('choose')}</option>
                  {hold.entries.map((entry) => (
                    <option key={entry.code} value={entry.code}>
                      {hold.label(entry.code)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <p className="text-sm font-medium">{t('hold_next_step')}</p>
            <NextStepFields
              value={step}
              onChange={setStep}
              organizationId={patient.organizationId}
            />
            {stepRequired ? (
              <p className="text-xs text-destructive">{t('hold_next_step_required')}</p>
            ) : null}
          </>
        ) : null}
        <Field label={t('notes')}>
          {(props) => (
            <Textarea {...props} value={notes} onChange={(event) => setNotes(event.target.value)} />
          )}
        </Field>
      </FormDialog>
    </Panel>
  );
}

function NextSteps({ chart, canWrite }: { chart: PatientChart; canWrite: boolean }) {
  const { t } = useTranslation('chart');
  const fmt = useFormatters();
  const { patient, openNextSteps } = chart;
  const specialty = useCatalog('specialty', patient.organizationId);
  const create = useCreateStep(patient.id);
  const update = useUpdateStep(patient.id);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<StepDraft>(emptyStep());
  const [closing, setClosing] = useState<string | null>(null);
  const [doneNote, setDoneNote] = useState('');
  const [replacement, setReplacement] = useState<StepDraft>(emptyStep());
  const last = openNextSteps.length === 1;
  const active = patient.candidacyStatus !== 'operated';

  return (
    <Panel
      id="h-steps"
      title={t('steps_title')}
      actions={
        canWrite ? (
          <Button
            size="sm"
            className="min-h-11 md:min-h-8"
            onClick={() => {
              create.reset();
              setDraft(emptyStep());
              setAdding(true);
            }}
          >
            {t('step_add')}
          </Button>
        ) : null
      }
    >
      {openNextSteps.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('no_next_step')}</p>
      ) : (
        <ul className="space-y-2">
          {openNextSteps.map((step) => (
            <li
              key={step.id}
              className={cn(
                'flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm',
                step.overdue && 'border-[#a4161a] bg-[#f9dcdc] text-[#a4161a]',
              )}
            >
              <div className="min-w-0">
                <p className="font-medium">{step.what}</p>
                <p className="text-xs">
                  {specialty.label(step.specialtyCode)}
                  {step.assigneeName ? ` · ${step.assigneeName}` : ''}
                  {step.dueDate ? ` · ${fmt.wall.date(step.dueDate)}` : ''}
                  {step.overdue ? ` · ${t('overdue')}` : ''}
                </p>
              </div>
              {canWrite ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="min-h-11 md:min-h-8"
                  onClick={() => {
                    update.reset();
                    setDoneNote('');
                    setReplacement(emptyStep(step.specialtyCode));
                    setClosing(step.id);
                  }}
                >
                  {t('step_complete')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <FormDialog
        open={adding}
        onOpenChange={setAdding}
        title={t('step_add')}
        onSubmit={() =>
          stepValid(draft) && create.mutate(stepBody(draft), { onSuccess: () => setAdding(false) })
        }
        busy={create.isPending}
        error={create.error}
      >
        <NextStepFields value={draft} onChange={setDraft} organizationId={patient.organizationId} />
      </FormDialog>
      <FormDialog
        open={closing !== null}
        onOpenChange={(next) => !next && setClosing(null)}
        title={t('step_complete')}
        description={last && active ? t('step_last_hint') : undefined}
        onSubmit={() => {
          if (closing === null) return;
          if (last && active && !stepValid(replacement)) return;
          update.mutate(
            {
              stepId: closing,
              body: {
                status: 'done',
                ...(doneNote.trim() ? { doneNote: doneNote.trim() } : {}),
                ...(last && active ? { replacement: stepBody(replacement) } : {}),
              },
            },
            { onSuccess: () => setClosing(null) },
          );
        }}
        busy={update.isPending}
        error={update.error}
      >
        <Field label={t('step_done_note')}>
          {(props) => (
            <Input
              {...props}
              className={controlClass}
              maxLength={2000}
              value={doneNote}
              onChange={(event) => setDoneNote(event.target.value)}
            />
          )}
        </Field>
        {last && active ? (
          <>
            <p className="text-sm font-medium">{t('step_replacement')}</p>
            <NextStepFields
              value={replacement}
              onChange={setReplacement}
              organizationId={patient.organizationId}
            />
          </>
        ) : null}
      </FormDialog>
    </Panel>
  );
}

function Timeline({ patientId }: { patientId: string }) {
  const { t } = useTranslation('chart');
  const fmt = useFormatters();
  const [kind, setKind] = useState('');
  const timeline = useQuery(timelineQuery(patientId, kind));
  const specialty = useCatalog('specialty');
  return (
    <Panel id="h-tl" title={t('timeline_title')}>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('timeline_filter')}>
        {['', ...TIMELINE_KINDS].map((k) => (
          <Button
            key={k || 'all'}
            size="sm"
            variant={kind === k ? 'default' : 'outline'}
            aria-pressed={kind === k}
            className="min-h-11 md:min-h-8"
            onClick={() => setKind(k)}
          >
            {t(`timeline_kind.${k || 'all'}`)}
          </Button>
        ))}
      </div>
      {timeline.isPending ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : timeline.data && timeline.data.length > 0 ? (
        <ul className="divide-y">
          {timeline.data.map((entry) => (
            <li
              key={`${entry.kind}-${entry.id}`}
              className="grid grid-cols-[5.5rem_1fr] gap-3 py-2 text-sm"
            >
              <span className="font-mono text-xs text-muted-foreground">{fmt.date(entry.at)}</span>
              <div className="min-w-0">
                <p>
                  <span className="mr-2 rounded bg-muted px-1.5 py-0.5 text-xs">
                    {t(`timeline_kind.${entry.kind}`)}
                  </span>
                  <span className="font-medium">{entry.title}</span>
                </p>
                {entry.detail ? (
                  <p className="break-words text-muted-foreground">{entry.detail}</p>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  {[
                    entry.specialtyCode === 'other'
                      ? t('tab_other')
                      : entry.specialtyCode
                        ? specialty.label(entry.specialtyCode)
                        : null,
                    entry.actorName,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t('timeline_empty')}</p>
      )}
    </Panel>
  );
}

export function OverviewTab({
  chart,
  onOpenTab,
}: {
  chart: PatientChart;
  onOpenTab: (tab: string) => void;
}) {
  const { t } = useTranslation('chart');
  const { can } = useAuth();
  const canWrite = can('patients.write') || can('clinical.write');
  return (
    <div className="space-y-4">
      {chart.suggestions.length > 0 ? (
        <div
          role="note"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed bg-muted/40 p-3 text-sm"
        >
          <span>
            {t('suggestions_note', { count: chart.suggestions.length })}{' '}
            {t('suggestions_never_required')}
          </span>
          <Button
            size="sm"
            variant="outline"
            className="min-h-11 md:min-h-8"
            onClick={() => onOpenTab('media')}
          >
            {t('tab_media')}
          </Button>
        </div>
      ) : null}
      <TreatmentPath patientId={chart.patient.id} organizationId={chart.patient.organizationId} />
      <Candidacy chart={chart} canWrite={can('patients.write') || can('screening.run')} />
      <NextSteps chart={chart} canWrite={canWrite} />
      {chart.rounds.length > 0 ? (
        <Panel id="h-rounds" title={t('rounds_title')}>
          <ul className="flex flex-wrap gap-2 text-sm">
            {chart.rounds.map((round) => (
              <li key={round.id} className="rounded-md border px-2 py-1">
                {round.name}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      <Timeline patientId={chart.patient.id} />
    </div>
  );
}
