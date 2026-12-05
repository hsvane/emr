/**
 * Group review days (plan/17): a day with a place where several operated patients are seen
 * together. Create/update the day, then assign patients of the same organization.
 */
import { useQuery } from '@tanstack/react-query';
import { CalendarPlus, Pencil, UserPlus, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { DatePicker } from '@/components/date-picker';
import { ErrorAlert, Field, PageHeader } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/session';
import { useOrg, useOrgFilter } from '@/features/emr/org-context';
import { useFormatters } from '@/lib/format';

import {
  followupPatientsQuery,
  patientSearchQuery,
  reviewDaysQuery,
  useCreateReviewDay,
  usePutReviewDayPatients,
  useUpdateReviewDay,
  type PatientSummary,
  type ReviewDay,
} from './api.js';
import { clockOf, useAgeText } from './labels.js';

export function ReviewDaysPage() {
  const { t } = useTranslation('surgery');
  const { can } = useAuth();
  const { wall } = useFormatters();
  const ageText = useAgeText();
  const filter = useOrgFilter();
  const days = useQuery(reviewDaysQuery(filter.organizationId));
  const canWrite = can('postop.write');
  const [editing, setEditing] = useState<ReviewDay | 'new' | null>(null);
  const [assigning, setAssigning] = useState<ReviewDay | null>(null);
  const putPatients = usePutReviewDayPatients();

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('review_days_title')}
        description={t('review_days_description')}
        actions={
          canWrite ? (
            <Button onClick={() => setEditing('new')}>
              <CalendarPlus />
              {t('new_review_day')}
            </Button>
          ) : null
        }
      />
      {days.isPending ? <Skeleton className="h-40 w-full" /> : null}
      {days.isError ? <ErrorAlert error={days.error} /> : null}
      {days.data?.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{t('review_days_empty')}</p>
      ) : null}
      <ErrorAlert error={putPatients.error} />
      <div className="grid gap-4 md:grid-cols-2">
        {days.data?.map((day) => (
          <Card key={day.id} className="gap-3 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">
                  {wall.date(day.date)}
                  {day.time ? (
                    <span className="ml-2 font-mono text-sm">{clockOf(wall.time, day.time)}</span>
                  ) : null}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {day.place}
                  {day.doctorName ? ` · ${day.doctorName}` : ''}
                </p>
                {day.notes ? <p className="pt-1 text-sm">{day.notes}</p> : null}
              </div>
              {canWrite ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('edit')}
                  onClick={() => setEditing(day)}
                >
                  <Pencil />
                </Button>
              ) : null}
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold">
                {t('review_patients')}{' '}
                <span className="font-mono text-xs text-muted-foreground">
                  {day.patients.length}
                </span>
              </h3>
              {day.patients.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('review_no_patients')}</p>
              ) : (
                <ul className="divide-y rounded-lg border text-sm">
                  {day.patients.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                      <span>
                        {p.displayName} <span className="text-muted-foreground">{ageText(p)}</span>
                      </span>
                      {canWrite ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          aria-label={t('remove_patient', { name: p.displayName })}
                          disabled={putPatients.isPending}
                          onClick={() =>
                            putPatients.mutate({
                              id: day.id,
                              patientIds: day.patients
                                .filter((x) => x.id !== p.id)
                                .map((x) => x.id),
                            })
                          }
                        >
                          <X />
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              {canWrite ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2 h-9"
                  onClick={() => setAssigning(day)}
                >
                  <UserPlus />
                  {t('assign_patients')}
                </Button>
              ) : null}
            </div>
          </Card>
        ))}
      </div>
      {editing ? (
        <ReviewDayDialog
          day={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {assigning ? <AssignDialog day={assigning} onClose={() => setAssigning(null)} /> : null}
    </div>
  );
}

function ReviewDayDialog({ day, onClose }: { day: ReviewDay | null; onClose: () => void }) {
  const { t } = useTranslation('surgery');
  const { organizations, defaultOrganizationId } = useOrg();
  const locals = organizations.filter((org) => org.kind === 'local');
  const create = useCreateReviewDay();
  const update = useUpdateReviewDay();
  const [organizationId, setOrganizationId] = useState(
    day?.organizationId ?? defaultOrganizationId ?? '',
  );
  const [date, setDate] = useState(day?.date ?? '');
  const [time, setTime] = useState(day?.time ?? '');
  const [place, setPlace] = useState(day?.place ?? '');
  const [notes, setNotes] = useState(day?.notes ?? '');
  const busy = create.isPending || update.isPending;
  const valid = date !== '' && place.trim() !== '' && (day !== null || organizationId !== '');

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const common = { date, time: time || null, place: place.trim(), notes: notes.trim() || null };
    if (day) update.mutate({ id: day.id, body: common }, { onSuccess: onClose });
    else create.mutate({ organizationId, ...common }, { onSuccess: onClose });
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <form className="grid gap-4" onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{day ? t('edit_review_day') : t('new_review_day')}</DialogTitle>
            <DialogDescription>{t('review_day_form_hint')}</DialogDescription>
          </DialogHeader>
          <ErrorAlert error={create.error ?? update.error} />
          {day === null && locals.length !== 1 ? (
            <Field label={t('organization')}>
              {(props) => (
                <Select
                  {...props}
                  value={organizationId}
                  onChange={(e) => setOrganizationId(e.target.value)}
                >
                  <option value="">{t('organization_placeholder')}</option>
                  {locals.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('date')}>
              {(props) => <DatePicker {...props} mode="date" value={date} onChange={setDate} />}
            </Field>
            <Field label={t('time')}>
              {(props) => (
                <Input
                  {...props}
                  type="time"
                  className="font-mono"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                />
              )}
            </Field>
          </div>
          <Field label={t('place')}>
            {(props) => (
              <Input
                {...props}
                required
                maxLength={200}
                value={place}
                onChange={(e) => setPlace(e.target.value)}
              />
            )}
          </Field>
          <Field label={t('notes')}>
            {(props) => (
              <Textarea
                {...props}
                rows={3}
                maxLength={2000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            )}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={busy || !valid}>
              {t('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AssignDialog({ day, onClose }: { day: ReviewDay; onClose: () => void }) {
  const { t } = useTranslation('surgery');
  const ageText = useAgeText();
  const put = usePutReviewDayPatients();
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Map<string, PatientSummary>>(
    () => new Map(day.patients.map((p) => [p.id, p])),
  );
  const followups = useQuery(followupPatientsQuery(day.organizationId));
  const search = useQuery(patientSearchQuery(q.trim(), day.organizationId));
  const toggle = (patient: PatientSummary, on: boolean) =>
    setSelected((current) => {
      const next = new Map(current);
      if (on) next.set(patient.id, patient);
      else next.delete(patient.id);
      return next;
    });

  const suggested = (followups.data?.items ?? []).filter(
    (p) => p.nextStep?.createdFrom === 'discharge',
  );
  const shown = q.trim().length >= 2 ? (search.data?.items ?? []) : suggested;
  // Chosen patients stay visible even when the current list no longer includes them.
  const rows = [...selected.values(), ...shown.filter((p) => !selected.has(p.id))];

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('assign_patients')}</DialogTitle>
          <DialogDescription>{t('assign_hint')}</DialogDescription>
        </DialogHeader>
        <ErrorAlert error={put.error} />
        <Input
          type="search"
          aria-label={t('search_patients')}
          placeholder={t('search_patients')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          {q.trim().length >= 2 ? t('search_results') : t('suggested_followups')}
        </p>
        <ul className="max-h-72 overflow-y-auto">
          {rows.length === 0 ? (
            <li className="py-6 text-center text-sm text-muted-foreground">
              {t('no_patients_found')}
            </li>
          ) : null}
          {rows.map((p) => (
            <li key={p.id}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-muted">
                <Checkbox
                  checked={selected.has(p.id)}
                  onCheckedChange={(value) => toggle(p, value === true)}
                />
                <span className="flex-1 text-sm">
                  {p.displayName} <span className="text-muted-foreground">{ageText(p)}</span>
                </span>
                <span className="font-mono text-xs text-muted-foreground">{p.mrn}</span>
              </label>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            disabled={put.isPending}
            onClick={() =>
              put.mutate({ id: day.id, patientIds: [...selected.keys()] }, { onSuccess: onClose })
            }
          >
            {t('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
