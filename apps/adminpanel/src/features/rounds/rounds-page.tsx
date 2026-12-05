/** Surgery rounds list and "New round" dialog (plan/16, wireframe "Rounds"). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Controller, useForm, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';

import { DatePicker } from '@/components/date-picker';
import { ErrorAlert, Field, PageHeader, SubmitButton } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/features/auth/session';
import { activeEntries, catalogQuery, labelOf, organizationsQuery } from '@/features/emr/api';
import { useOrg, useOrgFilter } from '@/features/emr/org-context';
import { useFormatters } from '@/lib/format';
import { applyServerErrors } from '@/lib/forms';

import { roundKeys, roundsApi, roundsQuery, type Round } from './api.js';
import { roundDateRules } from './round-dates.js';

export function RoundsPage() {
  const { t } = useTranslation('rounds');
  const { can } = useAuth();
  const filter = useOrgFilter();
  const rounds = useQuery(roundsQuery(filter.organizationId));
  const [creating, setCreating] = useState(false);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('list.title')}
        description={t('list.description')}
        actions={
          <>
            <Button asChild variant="outline" className="min-h-11">
              <Link to="/rounds/review-days">{t('list.review_days')}</Link>
            </Button>
            {can('rounds.manage') ? (
              <Button className="min-h-11" onClick={() => setCreating(true)}>
                {t('list.new')}
              </Button>
            ) : null}
          </>
        }
      />
      {rounds.isPending ? <Skeleton className="h-40 w-full" /> : null}
      {rounds.isError ? <ErrorAlert error={rounds.error} /> : null}
      {rounds.data ? <RoundsTable rounds={rounds.data} /> : null}
      {creating ? <NewRoundDialog onClose={() => setCreating(false)} /> : null}
    </div>
  );
}

function RoundsTable({ rounds }: { rounds: Round[] }) {
  const { t } = useTranslation('rounds');
  const formatters = useFormatters();
  if (rounds.length === 0)
    return <p className="text-sm text-muted-foreground">{t('list.empty')}</p>;
  const range = (round: Round) => {
    const { surgeryStartDate: start, surgeryEndDate: end, screeningDate } = round;
    if (!start || !end)
      return screeningDate
        ? `${formatters.wall.date(screeningDate)} · ${t('list.no_surgery')}`
        : t('list.no_surgery');
    return start === end
      ? formatters.wall.date(start)
      : `${formatters.wall.date(start)} – ${formatters.wall.date(end)}`;
  };
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('list.name')}</TableHead>
            <TableHead>{t('list.type')}</TableHead>
            <TableHead>{t('list.dates')}</TableHead>
            <TableHead>{t('list.hospital')}</TableHead>
            <TableHead>{t('list.status')}</TableHead>
            <TableHead className="text-right">{t('list.candidates')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rounds.map((round) => (
            <TableRow key={round.id}>
              <TableCell>
                <Link
                  className="font-medium text-primary hover:underline"
                  to={`/rounds/${round.id}`}
                >
                  {round.name}
                </Link>
              </TableCell>
              <TableCell>{t(`types.${round.type}`)}</TableCell>
              <TableCell className="whitespace-nowrap">{range(round)}</TableCell>
              <TableCell>{round.hospital}</TableCell>
              <TableCell>
                <Badge variant="outline">{t(`statuses.${round.status}`)}</Badge>
              </TableCell>
              <TableCell className="text-right font-mono">{round.candidateCount}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

interface NewRoundValues {
  type: 'mission' | 'local';
  organizationId: string;
  partnerOrgId: string;
  name: string;
  hospital: string;
  cityMunicipalityCode: string;
  screeningDate: string;
  surgeryStartDate: string;
  surgeryEndDate: string;
  tablesCount: number;
  firstCaseTime: string;
  closeTime: string;
  turnoverMinutes: number;
}

function NewRoundDialog({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation('rounds');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { organizations, defaultOrganizationId } = useOrg();
  const locals = organizations.filter((org) => org.kind === 'local');
  const form = useForm<NewRoundValues>({
    defaultValues: {
      type: 'mission',
      organizationId: defaultOrganizationId ?? locals[0]?.id ?? '',
      partnerOrgId: '',
      name: '',
      hospital: '',
      cityMunicipalityCode: '',
      screeningDate: '',
      surgeryStartDate: '',
      surgeryEndDate: '',
      tablesCount: 3,
      firstCaseTime: '07:00',
      closeTime: '17:00',
      turnoverMinutes: 10,
    },
  });
  const type = form.watch('type');
  const orgId = form.watch('organizationId');
  const all = useQuery(organizationsQuery()).data ?? [];
  const linked = all.find((org) => org.id === orgId)?.linkedOrganizationIds ?? [];
  const partners = all.filter((org) => org.kind !== 'local' && linked.includes(org.id));
  const orgCity = all.find((org) => org.id === orgId)?.cityMunicipalityCode ?? '';
  const cities = useQuery(catalogQuery('municipality', orgId || undefined));
  // The round's city starts as the organization's; registration pre-selects it later.
  useEffect(() => {
    form.setValue('cityMunicipalityCode', orgCity);
  }, [form, orgCity]);

  const create = useMutation({
    mutationFn: (v: NewRoundValues) =>
      roundsApi.create({
        organizationId: v.organizationId,
        type: v.type,
        ...(v.type === 'mission' && v.partnerOrgId ? { partnerOrgId: v.partnerOrgId } : {}),
        name: v.name.trim(),
        hospital: v.hospital.trim(),
        cityMunicipalityCode: v.cityMunicipalityCode,
        screeningDate: v.screeningDate || null,
        surgeryStartDate: v.surgeryStartDate || null,
        surgeryEndDate: v.surgeryEndDate || null,
        tablesCount: Number(v.tablesCount),
        firstCaseTime: v.firstCaseTime,
        closeTime: v.closeTime,
        turnoverMinutes: Number(v.turnoverMinutes),
      }),
    onSuccess: async (round) => {
      await queryClient.invalidateQueries({ queryKey: roundKeys.all });
      onClose();
      void navigate(`/rounds/${round.id}/setup`);
    },
    onError: (error) => {
      applyServerErrors(form.setError, error);
    },
  });
  const errors = form.formState.errors;
  const required = t('form.required');
  const dateRules = roundDateRules(required, t('form.screening_required'));
  const surgeryStart = form.watch('surgeryStartDate');
  const surgeryEnd = form.watch('surgeryEndDate');
  // Tables and OR times only matter when the round operates.
  const operates = type === 'mission' || Boolean(surgeryStart || surgeryEnd);
  const surgeryHint = type === 'local' ? t('fields.surgery_optional_hint') : undefined;

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('new.title')}</DialogTitle>
          <DialogDescription>{t('new.description')}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={form.handleSubmit((v) => create.mutate(v))}
          className="grid gap-4 sm:grid-cols-2"
        >
          <div className="sm:col-span-2">
            <ErrorAlert error={create.error} />
          </div>
          <Field label={t('fields.type')}>
            {(props) => (
              <Select {...props} className="min-h-11" {...form.register('type')}>
                <option value="mission">{t('types.mission')}</option>
                <option value="local">{t('types.local')}</option>
              </Select>
            )}
          </Field>
          <Field label={t('fields.organization')} error={errors.organizationId?.message}>
            {(props) => (
              <Select
                {...props}
                className="min-h-11"
                {...form.register('organizationId', { required })}
              >
                {locals.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {type === 'mission' ? (
            <Field label={t('fields.partner')} className="sm:col-span-2">
              {(props) => (
                <Select {...props} className="min-h-11" {...form.register('partnerOrgId')}>
                  <option value="">{t('fields.no_partner')}</option>
                  {partners.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : null}
          <Field label={t('fields.name')} error={errors.name?.message}>
            {(props) => (
              <Input {...props} className="min-h-11" {...form.register('name', { required })} />
            )}
          </Field>
          <Field label={t('fields.hospital')} error={errors.hospital?.message}>
            {(props) => (
              <Input {...props} className="min-h-11" {...form.register('hospital', { required })} />
            )}
          </Field>
          <Field label={t('fields.screening_date')} error={errors.screeningDate?.message}>
            {(props) => (
              <Controller
                control={form.control}
                name="screeningDate"
                rules={dateRules.screeningDate}
                render={({ field }) => (
                  <DatePicker
                    {...props}
                    mode="date"
                    clearable
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              />
            )}
          </Field>
          <Field
            label={t('fields.city')}
            hint={t('fields.city_hint')}
            error={errors.cityMunicipalityCode?.message}
          >
            {(props) => (
              <Select
                {...props}
                className="min-h-11"
                {...form.register('cityMunicipalityCode', { required })}
              >
                <option value="">{t('fields.choose_city')}</option>
                {activeEntries(cities.data).map((entry) => (
                  <option key={entry.code} value={entry.code}>
                    {labelOf(entry.labels, i18n.language, entry.code)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label={t('fields.surgery_start')}
            hint={surgeryHint}
            error={errors.surgeryStartDate?.message}
          >
            {(props) => (
              <Controller
                control={form.control}
                name="surgeryStartDate"
                rules={dateRules.surgeryStartDate}
                render={({ field }) => (
                  <DatePicker
                    {...props}
                    mode="date"
                    clearable={type === 'local'}
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              />
            )}
          </Field>
          <Field
            label={t('fields.surgery_end')}
            hint={surgeryHint}
            error={errors.surgeryEndDate?.message}
          >
            {(props) => (
              <Controller
                control={form.control}
                name="surgeryEndDate"
                rules={dateRules.surgeryEndDate}
                render={({ field }) => (
                  <DatePicker
                    {...props}
                    mode="date"
                    clearable={type === 'local'}
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              />
            )}
          </Field>
          {operates ? <OrFields form={form} /> : null}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common:actions.cancel')}
            </Button>
            <SubmitButton busy={create.isPending} className="min-h-11">
              {t('new.submit')}
            </SubmitButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Operating tables, turnover and OR hours: only for a round with surgery days. */
function OrFields({ form }: { form: UseFormReturn<NewRoundValues> }) {
  const { t } = useTranslation('rounds');
  return (
    <>
      <Field label={t('fields.tables')}>
        {(props) => (
          <Input
            {...props}
            type="number"
            min={1}
            max={12}
            className="min-h-11"
            {...form.register('tablesCount', { valueAsNumber: true })}
          />
        )}
      </Field>
      <Field label={t('fields.turnover')}>
        {(props) => (
          <Input
            {...props}
            type="number"
            min={0}
            max={120}
            className="min-h-11"
            {...form.register('turnoverMinutes', { valueAsNumber: true })}
          />
        )}
      </Field>
      <Field label={t('fields.first_case')}>
        {(props) => (
          <Input
            {...props}
            type="time"
            className="min-h-11 font-mono"
            {...form.register('firstCaseTime')}
          />
        )}
      </Field>
      <Field label={t('fields.close_time')}>
        {(props) => (
          <Input
            {...props}
            type="time"
            className="min-h-11 font-mono"
            {...form.register('closeTime')}
          />
        )}
      </Field>
    </>
  );
}
