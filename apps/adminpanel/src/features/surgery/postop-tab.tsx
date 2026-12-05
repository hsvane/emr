/**
 * Post-op board (plan/17): per operated case the surgeon's operative note, PACU notes and the
 * "cleared for discharge" step that creates the follow-up next steps.
 */
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorAlert } from '@/components/form';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/session';
import { useFormatters } from '@/lib/format';

import {
  postopQuery,
  useDischarge,
  useOperativeNote,
  usePacuNote,
  type PostopCase,
} from './api.js';
import { clockOf, useAgeText, useCatalog } from './labels.js';

export function PostopTab({ roundId }: { roundId: string }) {
  const { t } = useTranslation('surgery');
  const board = useQuery(postopQuery(roundId));
  if (board.isPending) return <Skeleton className="h-60 w-full" />;
  if (board.isError) return <ErrorAlert error={board.error} />;
  if (board.data.length === 0) {
    return <p className="py-10 text-center text-sm text-muted-foreground">{t('postop_empty')}</p>;
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t('postop_hint')}</p>
      {board.data.map((item) => (
        <PostopCard key={item.case.id} roundId={roundId} item={item} />
      ))}
    </div>
  );
}

function PostopCard({ roundId, item }: { roundId: string; item: PostopCase }) {
  const { t } = useTranslation('surgery');
  const { can } = useAuth();
  const { wall, dateTime } = useFormatters();
  const ageText = useAgeText();
  const procedures = useCatalog('procedure', item.case.patient.organizationId);
  const canWrite = can('postop.write');
  const procedureText = item.case.procedures.map((p) => procedures.label(p.code)).join(' + ');
  const discharge = useDischarge(roundId);
  const cleared = item.case.clearedAt !== null;
  const nextStep = item.case.patient.nextStep;

  return (
    <Card className="gap-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold">
            {item.case.patient.displayName}{' '}
            <span className="text-sm font-normal text-muted-foreground">
              {ageText(item.case.patient)}
            </span>
          </h3>
          <p className="text-sm text-muted-foreground">
            {procedureText}
            {item.case.caseDate ? (
              <>
                {' · '}
                {wall.date(item.case.caseDate)}{' '}
                <span className="font-mono">{clockOf(wall.time, item.case.plannedStart)}</span>
              </>
            ) : null}
          </p>
        </div>
        {cleared ? (
          <Badge>
            <CheckCircle2 />
            {t('cleared')}
          </Badge>
        ) : (
          <Badge variant="outline">{t('not_cleared')}</Badge>
        )}
      </div>

      <section className="space-y-2">
        <h4 className="text-sm font-semibold">{t('operative_note')}</h4>
        {item.operativeNote ? (
          <div className="space-y-1 rounded-lg bg-muted/50 p-3 text-sm">
            <p className="font-medium">{item.operativeNote.procedurePerformed}</p>
            {item.operativeNote.findings ? <p>{item.operativeNote.findings}</p> : null}
            {item.operativeNote.complications ? (
              <p>
                <span className="font-medium">{t('complications')}:</span>{' '}
                {item.operativeNote.complications}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              {item.operativeNote.surgeonName ?? t('unknown_author')} ·{' '}
              {dateTime(item.operativeNote.createdAt)}
            </p>
          </div>
        ) : null}
        {canWrite ? (
          <OperativeNoteForm roundId={roundId} item={item} initial={procedureText} />
        ) : !item.operativeNote ? (
          <p className="text-sm text-muted-foreground">{t('no_operative_note')}</p>
        ) : null}
      </section>

      <section className="space-y-2">
        <h4 className="text-sm font-semibold">{t('pacu_notes')}</h4>
        {item.pacuNotes.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('no_pacu_notes')}</p>
        ) : (
          <ul className="space-y-2">
            {item.pacuNotes.map((note) => (
              <li key={note.id} className="rounded-lg bg-muted/50 p-3 text-sm">
                <p className="whitespace-pre-wrap">{note.body}</p>
                <p className="text-xs text-muted-foreground">
                  {note.authorName ?? t('unknown_author')} · {dateTime(note.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
        {canWrite ? <PacuForm roundId={roundId} caseId={item.case.id} /> : null}
      </section>

      <section className="space-y-2">
        <h4 className="text-sm font-semibold">{t('discharge')}</h4>
        {cleared ? (
          <Alert>
            <CheckCircle2 />
            <AlertTitle>
              {t('cleared_by', {
                name: item.clearedByName ?? t('unknown_author'),
                at: item.case.clearedAt ? dateTime(item.case.clearedAt) : '',
              })}
            </AlertTitle>
            {nextStep ? (
              <AlertDescription>
                {t('followup_created')}: {nextStep.what}
                {nextStep.dueDate ? ` · ${wall.date(nextStep.dueDate)}` : ''}
              </AlertDescription>
            ) : null}
          </Alert>
        ) : canWrite ? (
          <>
            <ErrorAlert error={discharge.error} />
            <Button disabled={discharge.isPending} onClick={() => discharge.mutate(item.case.id)}>
              {t('clear_for_discharge')}
            </Button>
            <p className="text-xs text-muted-foreground">{t('discharge_hint')}</p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{t('not_cleared')}</p>
        )}
      </section>
    </Card>
  );
}

function OperativeNoteForm({
  roundId,
  item,
  initial,
}: {
  roundId: string;
  item: PostopCase;
  initial: string;
}) {
  const { t } = useTranslation('surgery');
  const save = useOperativeNote(roundId);
  const note = item.operativeNote;
  const [performed, setPerformed] = useState(note?.procedurePerformed ?? initial);
  const [findings, setFindings] = useState(note?.findings ?? '');
  const [complications, setComplications] = useState(note?.complications ?? '');
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        setSaved(false);
        save.mutate(
          {
            id: item.case.id,
            body: {
              procedurePerformed: performed,
              findings: findings.trim() || null,
              complications: complications.trim() || null,
            },
          },
          { onSuccess: () => setSaved(true) },
        );
      }}
    >
      <ErrorAlert error={save.error} />
      <div className="grid gap-1.5">
        <Label htmlFor={`${item.case.id}-performed`}>{t('procedure_performed')}</Label>
        <Input
          id={`${item.case.id}-performed`}
          required
          maxLength={300}
          value={performed}
          onChange={(e) => setPerformed(e.target.value)}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${item.case.id}-findings`}>{t('findings')}</Label>
        <Textarea
          id={`${item.case.id}-findings`}
          rows={3}
          maxLength={8000}
          value={findings}
          onChange={(e) => setFindings(e.target.value)}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${item.case.id}-complications`}>{t('complications')}</Label>
        <Textarea
          id={`${item.case.id}-complications`}
          rows={2}
          maxLength={4000}
          value={complications}
          onChange={(e) => setComplications(e.target.value)}
        />
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={save.isPending || performed.trim() === ''}>
          {note ? t('update_operative_note') : t('save_operative_note')}
        </Button>
        {saved ? <span className="text-sm text-muted-foreground">{t('saved')}</span> : null}
      </div>
    </form>
  );
}

function PacuForm({ roundId, caseId }: { roundId: string; caseId: string }) {
  const { t } = useTranslation('surgery');
  const add = usePacuNote(roundId);
  const [body, setBody] = useState('');
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        add.mutate({ id: caseId, body: { body } }, { onSuccess: () => setBody('') });
      }}
    >
      <ErrorAlert error={add.error} />
      <Textarea
        aria-label={t('pacu_note')}
        placeholder={t('pacu_placeholder')}
        rows={2}
        maxLength={8000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <div>
        <Button type="submit" variant="outline" disabled={add.isPending || body.trim() === ''}>
          {t('add_pacu_note')}
        </Button>
      </div>
    </form>
  );
}
