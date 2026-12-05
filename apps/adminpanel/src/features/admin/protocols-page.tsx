/** Admin › Protocols & follow-up rules (plan/14, plan/17), per local organization. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorAlert, PageHeader } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Select } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/session';
import { activeEntries, catalogQuery, labelOf, type CatalogEntry } from '@/features/emr/api';
import { useOrg } from '@/features/emr/org-context';

import { adminApi, adminKeys, followupQuery, protocolQuery } from './api.js';

const CODE = /^[A-Za-z0-9_.-]+$/;

interface StepDraft {
  cleftType: string;
  stepCode: string;
  en: string;
  es: string;
  specialtyCode: string;
  ageFromMonths: string;
  ageToMonths: string;
  procedureCode: string;
  active: boolean;
}

interface RuleDraft {
  procedureCode: string;
  en: string;
  es: string;
  specialtyCode: string;
  offsetDays: string;
  active: boolean;
}

export function ProtocolsPage() {
  const { t } = useTranslation('admin');
  const { selected, organizations, select } = useOrg();
  const locals = organizations.filter((org) => org.kind === 'local');
  const organization = selected?.kind === 'local' ? selected : null;

  return (
    <div className="space-y-6">
      <PageHeader title={t('protocols.title')} description={t('protocols.description')} />
      {organization ? null : (
        <Alert>
          <AlertDescription className="space-y-2">
            <p>{t('protocols.choose_org')}</p>
            <div className="flex flex-wrap gap-2">
              {locals.map((org) => (
                <Button
                  key={org.id}
                  variant="outline"
                  className="min-h-11"
                  onClick={() => select(org.id)}
                >
                  {org.name}
                </Button>
              ))}
            </div>
          </AlertDescription>
        </Alert>
      )}
      {organization ? (
        <>
          <p className="text-sm">
            {t('protocols.organization')}: <strong>{organization.name}</strong>
          </p>
          <ProtocolEditor key={`p-${organization.id}`} organizationId={organization.id} />
          <FollowupEditor key={`f-${organization.id}`} organizationId={organization.id} />
        </>
      ) : null}
    </div>
  );
}

function useSpecialties(organizationId: string) {
  const { i18n } = useTranslation();
  const specialties = useQuery(catalogQuery('specialty', organizationId));
  const procedures = useQuery(catalogQuery('procedure', organizationId));
  const options = (entries: CatalogEntry[] | undefined) =>
    activeEntries(entries).map((entry) => ({
      code: entry.code,
      label: labelOf(entry.labels, i18n.language, entry.code),
    }));
  return { specialties: options(specialties.data), procedures: options(procedures.data) };
}

function ProtocolEditor({ organizationId }: { organizationId: string }) {
  const { t } = useTranslation('admin');
  const { can } = useAuth();
  const canManage = can('catalogs.manage');
  const queryClient = useQueryClient();
  const steps = useQuery(protocolQuery(organizationId));
  const { specialties, procedures } = useSpecialties(organizationId);
  const [draft, setDraft] = useState<StepDraft[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isOverride = (steps.data ?? []).some((step) => step.organizationId !== null);
  const toDraft = (): StepDraft[] =>
    (steps.data ?? []).map((step) => ({
      cleftType: step.cleftType,
      stepCode: step.stepCode,
      en: step.labels.en ?? '',
      es: step.labels.es ?? '',
      specialtyCode: step.specialtyCode,
      ageFromMonths: String(step.ageFromMonths),
      ageToMonths: String(step.ageToMonths),
      procedureCode: step.procedureCode ?? '',
      active: step.active,
    }));

  const save = useMutation({
    mutationFn: (rows: StepDraft[]) =>
      adminApi.setProtocol({
        organizationId,
        steps: rows.map((row) => ({
          cleftType: row.cleftType.trim(),
          stepCode: row.stepCode.trim(),
          labels: { en: row.en.trim(), ...(row.es.trim() ? { es: row.es.trim() } : {}) },
          specialtyCode: row.specialtyCode,
          ageFromMonths: Number(row.ageFromMonths),
          ageToMonths: Number(row.ageToMonths),
          procedureCode: row.procedureCode || null,
          active: row.active,
        })),
      }),
    onSuccess: async () => {
      setDraft(null);
      await queryClient.invalidateQueries({ queryKey: adminKeys.protocol(organizationId) });
    },
  });

  const update = (index: number, patch: Partial<StepDraft>) =>
    setDraft((rows) => (rows ?? []).map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const submit = () => {
    if (!draft) return;
    const invalid = draft.some(
      (row) =>
        !row.cleftType.trim() ||
        !CODE.test(row.stepCode.trim()) ||
        !row.en.trim() ||
        !row.specialtyCode ||
        !Number.isInteger(Number(row.ageFromMonths)) ||
        !Number.isInteger(Number(row.ageToMonths)) ||
        Number(row.ageToMonths) < Number(row.ageFromMonths),
    );
    setError(invalid ? t('protocols.invalid') : null);
    if (!invalid) save.mutate(draft);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {t('protocols.steps_title')}
          {steps.data ? (
            <Badge variant={isOverride ? 'secondary' : 'outline'}>
              {isOverride ? t('protocols.source_org') : t('protocols.source_default')}
            </Badge>
          ) : null}
        </CardTitle>
        <CardDescription>{t('protocols.steps_description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ErrorAlert error={steps.error ?? save.error} />
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        {steps.isPending ? <Skeleton className="h-32 w-full" /> : null}
        {steps.data && !draft ? (
          <>
            {steps.data.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t('protocols.no_steps')}</p>
            ) : null}
            <ol className="divide-y rounded-md border">
              {steps.data.map((step) => (
                <li
                  key={step.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3 text-sm"
                >
                  <span className="font-medium">{labelOf(step.labels, 'en', step.stepCode)}</span>
                  <Badge variant="outline" className="font-mono">
                    {step.cleftType}
                  </Badge>
                  <span className="text-muted-foreground">
                    {t('protocols.age_range', { from: step.ageFromMonths, to: step.ageToMonths })}
                  </span>
                  <span className="text-muted-foreground">
                    {specialties.find((s) => s.code === step.specialtyCode)?.label ??
                      step.specialtyCode}
                  </span>
                  {step.active ? null : <Badge variant="outline">{t('common.inactive')}</Badge>}
                </li>
              ))}
            </ol>
            {canManage ? (
              <div className="flex flex-wrap gap-2">
                <Button className="min-h-11" onClick={() => setDraft(toDraft())}>
                  {isOverride ? t('common.edit') : t('protocols.customize')}
                </Button>
                {isOverride ? (
                  <Button
                    variant="outline"
                    className="min-h-11"
                    disabled={save.isPending}
                    onClick={() => save.mutate([])}
                  >
                    {t('protocols.revert')}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}
        {draft ? (
          <div className="space-y-4">
            {draft.map((row, index) => (
              <fieldset
                key={index}
                className="grid gap-3 rounded-md border p-3 sm:grid-cols-2 lg:grid-cols-4"
              >
                <LabeledInput
                  label={t('protocols.cleft_type')}
                  value={row.cleftType}
                  mono
                  onChange={(v) => update(index, { cleftType: v })}
                  hint={t('protocols.cleft_type_hint')}
                />
                <LabeledInput
                  label={t('protocols.step_code')}
                  value={row.stepCode}
                  mono
                  onChange={(v) => update(index, { stepCode: v })}
                />
                <LabeledInput
                  label="English"
                  value={row.en}
                  onChange={(v) => update(index, { en: v })}
                />
                <LabeledInput
                  label="Español"
                  value={row.es}
                  onChange={(v) => update(index, { es: v })}
                />
                <LabeledSelect
                  label={t('protocols.specialty')}
                  value={row.specialtyCode}
                  options={specialties}
                  onChange={(v) => update(index, { specialtyCode: v })}
                />
                <LabeledSelect
                  label={t('protocols.procedure')}
                  value={row.procedureCode}
                  options={procedures}
                  empty={t('protocols.any_procedure')}
                  onChange={(v) => update(index, { procedureCode: v })}
                />
                <LabeledInput
                  label={t('protocols.age_from')}
                  value={row.ageFromMonths}
                  numeric
                  onChange={(v) => update(index, { ageFromMonths: v })}
                />
                <LabeledInput
                  label={t('protocols.age_to')}
                  value={row.ageToMonths}
                  numeric
                  onChange={(v) => update(index, { ageToMonths: v })}
                />
                <div className="flex min-h-11 items-center gap-2">
                  <Checkbox
                    id={`step-active-${index}`}
                    checked={row.active}
                    onCheckedChange={(next) => update(index, { active: next === true })}
                  />
                  <Label htmlFor={`step-active-${index}`}>{t('common.active')}</Label>
                </div>
                <div className="flex items-end">
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    onClick={() => setDraft((rows) => (rows ?? []).filter((_, i) => i !== index))}
                  >
                    {t('common.remove')}
                  </Button>
                </div>
              </fieldset>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() =>
                  setDraft((rows) => [
                    ...(rows ?? []),
                    {
                      cleftType: 'any',
                      stepCode: '',
                      en: '',
                      es: '',
                      specialtyCode: '',
                      ageFromMonths: '0',
                      ageToMonths: '12',
                      procedureCode: '',
                      active: true,
                    },
                  ])
                }
              >
                {t('protocols.add_step')}
              </Button>
              <Button className="min-h-11" disabled={save.isPending} onClick={submit}>
                {t('common.save')}
              </Button>
              <Button variant="outline" className="min-h-11" onClick={() => setDraft(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function FollowupEditor({ organizationId }: { organizationId: string }) {
  const { t, i18n } = useTranslation('admin');
  const { can } = useAuth();
  const canManage = can('catalogs.manage');
  const queryClient = useQueryClient();
  const rules = useQuery(followupQuery(organizationId));
  const { specialties, procedures } = useSpecialties(organizationId);
  const [draft, setDraft] = useState<RuleDraft[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toDraft = (): RuleDraft[] =>
    (rules.data ?? []).map((rule) => ({
      procedureCode: rule.procedureCode ?? '',
      en: rule.labels.en ?? '',
      es: rule.labels.es ?? '',
      specialtyCode: rule.specialtyCode,
      offsetDays: String(rule.offsetDays),
      active: rule.active,
    }));

  const save = useMutation({
    mutationFn: (rows: RuleDraft[]) =>
      adminApi.setFollowup({
        organizationId,
        rules: rows.map((row) => ({
          procedureCode: row.procedureCode || null,
          offsetDays: Number(row.offsetDays),
          labels: { en: row.en.trim(), ...(row.es.trim() ? { es: row.es.trim() } : {}) },
          specialtyCode: row.specialtyCode,
          active: row.active,
        })),
      }),
    onSuccess: async () => {
      setDraft(null);
      await queryClient.invalidateQueries({ queryKey: adminKeys.followup(organizationId) });
    },
  });

  const update = (index: number, patch: Partial<RuleDraft>) =>
    setDraft((rows) => (rows ?? []).map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const submit = () => {
    if (!draft) return;
    const invalid = draft.some(
      (row) =>
        !row.en.trim() ||
        !row.specialtyCode ||
        !Number.isInteger(Number(row.offsetDays)) ||
        Number(row.offsetDays) < 0 ||
        Number(row.offsetDays) > 3650,
    );
    setError(invalid ? t('protocols.invalid_rule') : null);
    if (!invalid) save.mutate(draft);
  };

  const procedureLabel = (code: string | null) =>
    code ? (procedures.find((p) => p.code === code)?.label ?? code) : t('protocols.any_procedure');

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('protocols.followup_title')}</CardTitle>
        <CardDescription>{t('protocols.followup_description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ErrorAlert error={rules.error ?? save.error} />
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        {rules.isPending ? <Skeleton className="h-32 w-full" /> : null}
        {rules.data && !draft ? (
          <>
            {rules.data.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t('protocols.no_rules')}</p>
            ) : null}
            <ul className="divide-y rounded-md border">
              {rules.data.map((rule) => (
                <li
                  key={rule.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3 text-sm"
                >
                  <span className="font-medium">{labelOf(rule.labels, i18n.language, '')}</span>
                  <span className="text-muted-foreground">
                    {procedureLabel(rule.procedureCode)}
                  </span>
                  <span className="text-muted-foreground">
                    {t('protocols.after_days', { count: rule.offsetDays })}
                  </span>
                  <span className="text-muted-foreground">
                    {specialties.find((s) => s.code === rule.specialtyCode)?.label ??
                      rule.specialtyCode}
                  </span>
                  {rule.active ? null : <Badge variant="outline">{t('common.inactive')}</Badge>}
                </li>
              ))}
            </ul>
            {canManage ? (
              <Button className="min-h-11" onClick={() => setDraft(toDraft())}>
                {t('common.edit')}
              </Button>
            ) : null}
          </>
        ) : null}
        {draft ? (
          <div className="space-y-4">
            {draft.map((row, index) => (
              <fieldset
                key={index}
                className="grid gap-3 rounded-md border p-3 sm:grid-cols-2 lg:grid-cols-3"
              >
                <LabeledInput
                  label="English"
                  value={row.en}
                  onChange={(v) => update(index, { en: v })}
                />
                <LabeledInput
                  label="Español"
                  value={row.es}
                  onChange={(v) => update(index, { es: v })}
                />
                <LabeledSelect
                  label={t('protocols.procedure')}
                  value={row.procedureCode}
                  options={procedures}
                  empty={t('protocols.any_procedure')}
                  onChange={(v) => update(index, { procedureCode: v })}
                />
                <LabeledSelect
                  label={t('protocols.specialty')}
                  value={row.specialtyCode}
                  options={specialties}
                  onChange={(v) => update(index, { specialtyCode: v })}
                />
                <LabeledInput
                  label={t('protocols.offset_days')}
                  value={row.offsetDays}
                  numeric
                  onChange={(v) => update(index, { offsetDays: v })}
                />
                <div className="flex items-end gap-4">
                  <div className="flex min-h-11 items-center gap-2">
                    <Checkbox
                      id={`rule-active-${index}`}
                      checked={row.active}
                      onCheckedChange={(next) => update(index, { active: next === true })}
                    />
                    <Label htmlFor={`rule-active-${index}`}>{t('common.active')}</Label>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    onClick={() => setDraft((rows) => (rows ?? []).filter((_, i) => i !== index))}
                  >
                    {t('common.remove')}
                  </Button>
                </div>
              </fieldset>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() =>
                  setDraft((rows) => [
                    ...(rows ?? []),
                    {
                      procedureCode: '',
                      en: '',
                      es: '',
                      specialtyCode: '',
                      offsetDays: '30',
                      active: true,
                    },
                  ])
                }
              >
                {t('protocols.add_rule')}
              </Button>
              <Button className="min-h-11" disabled={save.isPending} onClick={submit}>
                {t('common.save')}
              </Button>
              <Button variant="outline" className="min-h-11" onClick={() => setDraft(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function LabeledInput({
  label,
  value,
  onChange,
  mono,
  numeric,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  mono?: boolean;
  numeric?: boolean;
  hint?: string;
}) {
  return (
    <div className="grid gap-1.5">
      <Label>
        {label}
        <Input
          className={mono ? 'mt-1.5 font-mono' : 'mt-1.5'}
          value={value}
          inputMode={numeric ? 'numeric' : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      </Label>
      {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
    </div>
  );
}

function LabeledSelect({
  label,
  value,
  options,
  empty,
  onChange,
}: {
  label: string;
  value: string;
  options: { code: string; label: string }[];
  empty?: string;
  onChange: (value: string) => void;
}) {
  // A code that left the catalog (deactivated) stays selectable so the row is not silently changed.
  const known = options.some((option) => option.code === value);
  return (
    <div className="grid gap-1.5">
      <Label>
        {label}
        <Select className="mt-1.5" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{empty ?? '—'}</option>
          {known || !value ? null : <option value={value}>{value}</option>}
          {options.map((option) => (
            <option key={option.code} value={option.code}>
              {option.label}
            </option>
          ))}
        </Select>
      </Label>
    </div>
  );
}
