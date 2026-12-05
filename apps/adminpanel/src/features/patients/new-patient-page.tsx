/** New patient: the mobile-first registration form (plan/15, wireframe "Registration"). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Controller, useFieldArray, useForm, type Resolver } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import { ageOn, CreatePatientBody, IDENTIFIER_TYPES, SEXES, SIDES } from '@mjolnir/schemas';

import { DatePicker } from '@/components/date-picker';
import { ErrorAlert, Field, PageHeader, SubmitButton } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { todayIso } from '@/lib/format';
import { validate, validationMessage } from '@/lib/forms';
import { fieldErrorsOf } from '@/lib/request';
import { cn } from '@/lib/utils';

import { patientKeys, patientsApi } from './api.js';
import { activeEntries, catalogQuery, icd10Query, labelOf } from '../emr/api.js';
import { useOrg } from '../emr/org-context.js';

interface ContactValues {
  relationshipCode: string;
  name: string;
  phone: string;
  whatsapp: boolean;
  isLegalGuardian: boolean;
  isEmergency: boolean;
  livesWithPatient: boolean;
  sameAddress: boolean;
}

interface FormValues {
  organizationId: string;
  givenNames: string;
  fatherFamily: string;
  motherFamily: string;
  birthDate: string;
  sex: (typeof SEXES)[number] | '';
  identifierType: string;
  identifierValue: string;
  icd10Code: string;
  side: string;
  country: string;
  regionCode: string;
  municipalityCode: string;
  neighborhoodReference: string;
  addressLine: string;
  contacts: ContactValues[];
  needsLodging: boolean;
  needsTransport: boolean;
  needsFinancial: boolean;
  supportNotes: string;
  nextWhat: string;
  nextSpecialty: string;
  nextDue: string;
}

const COUNTRIES = ['BO', 'CO', 'US'] as const;

const blankContact = (): ContactValues => ({
  relationshipCode: '',
  name: '',
  phone: '',
  whatsapp: false,
  isLegalGuardian: false,
  isEmergency: false,
  livesWithPatient: false,
  sameAddress: false,
});

const orNull = (value: string) => (value.trim() ? value.trim() : null);

/** The API body of a form state; blank optionals become absent or null. */
function toBody(values: FormValues): unknown {
  return {
    organizationId: values.organizationId,
    givenNames: values.givenNames.trim(),
    fatherFamily: values.fatherFamily.trim(),
    motherFamily: orNull(values.motherFamily),
    birthDate: values.birthDate,
    sex: values.sex,
    country: values.country,
    regionCode: orNull(values.regionCode),
    municipalityCode: orNull(values.municipalityCode),
    neighborhoodReference: orNull(values.neighborhoodReference),
    addressLine: orNull(values.addressLine),
    needsLodging: values.needsLodging,
    needsTransport: values.needsTransport,
    needsFinancial: values.needsFinancial,
    supportNotes: orNull(values.supportNotes),
    identifiers:
      values.identifierType && values.identifierValue.trim()
        ? [
            {
              type: values.identifierType,
              country: values.country,
              value: values.identifierValue.trim(),
            },
          ]
        : [],
    ...(values.icd10Code
      ? {
          cleftDiagnosis: {
            icd10Code: values.icd10Code,
            isCleftDiagnosis: true,
            ...(values.side ? { side: values.side } : {}),
          },
        }
      : {}),
    contacts: values.contacts.map((contact) => ({
      relationshipCode: contact.relationshipCode,
      name: contact.name.trim(),
      phone: orNull(contact.phone),
      whatsapp: contact.whatsapp,
      isLegalGuardian: contact.isLegalGuardian,
      isEmergency: contact.isEmergency,
      livesWithPatient: contact.livesWithPatient,
      sameAddress: contact.sameAddress,
    })),
    nextStep: {
      what: values.nextWhat.trim(),
      specialtyCode: values.nextSpecialty,
      dueDate: orNull(values.nextDue),
    },
  };
}

/** API field (dotted path) → form field name. */
function formFieldOf(field: string): string {
  const map: Record<string, string> = {
    'cleftDiagnosis.icd10Code': 'icd10Code',
    'cleftDiagnosis.side': 'side',
    'identifiers.0.value': 'identifierValue',
    'identifiers.0.type': 'identifierType',
    'nextStep.what': 'nextWhat',
    'nextStep.specialtyCode': 'nextSpecialty',
    'nextStep.dueDate': 'nextDue',
  };
  return map[field] ?? field;
}

function hasGuardian(contacts: readonly { isLegalGuardian: boolean }[]): boolean {
  return contacts.some((contact) => contact.isLegalGuardian);
}

const resolver: Resolver<FormValues> = (values) => {
  const errors: Record<string, { type: string; message: string }> = {};
  for (const error of validate(CreatePatientBody, toBody(values))) {
    errors[formFieldOf(error.field)] = {
      type: error.code,
      message: validationMessage(error.code, error.params),
    };
  }
  return Object.keys(errors).length === 0
    ? { values, errors: {} }
    : { values: {}, errors: errors as never };
};

function Section({ step, title, children }: { step: number; title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          <span className="font-mono text-muted-foreground">{step} · </span>
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">{children}</CardContent>
    </Card>
  );
}

function CheckField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Label className="min-h-11 cursor-pointer gap-2">
      <Checkbox checked={checked} onCheckedChange={(value) => onChange(value === true)} />
      {label}
    </Label>
  );
}

export function NewPatientPage() {
  const { t, i18n } = useTranslation('patients');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { organizations, defaultOrganizationId, specialties: mySpecialties } = useOrg();
  const locals = organizations.filter((org) => org.kind === 'local');
  const [icdSearch, setIcdSearch] = useState('');

  const form = useForm<FormValues>({
    resolver,
    defaultValues: {
      organizationId: defaultOrganizationId ?? '',
      givenNames: '',
      fatherFamily: '',
      motherFamily: '',
      birthDate: '',
      sex: '',
      identifierType: '',
      identifierValue: '',
      icd10Code: '',
      side: '',
      country: 'BO',
      regionCode: '',
      municipalityCode: '',
      neighborhoodReference: '',
      addressLine: '',
      contacts: [blankContact()],
      needsLodging: false,
      needsTransport: false,
      needsFinancial: false,
      supportNotes: '',
      nextWhat: '',
      nextSpecialty: mySpecialties[0] ?? '',
      nextDue: '',
    },
  });
  const { control, register, handleSubmit, setError, setValue, watch, formState } = form;
  const { errors } = formState;
  const contacts = useFieldArray({ control, name: 'contacts' });

  const organizationId = watch('organizationId') || defaultOrganizationId || undefined;
  const birthDate = watch('birthDate');
  const country = watch('country');
  const regionCode = watch('regionCode');
  const icd10Code = watch('icd10Code');
  const watchedContacts = watch('contacts');

  const age = useMemo(() => {
    if (!birthDate) return null;
    try {
      return ageOn(birthDate, todayIso());
    } catch {
      return null;
    }
  }, [birthDate]);
  const minor = age !== null && age.years < 18;
  const guardianMissing = minor && !hasGuardian(watchedContacts);

  const sexes = SEXES;
  const relationships = useQuery(catalogQuery('relationship', organizationId));
  const specialties = useQuery(catalogQuery('specialty', organizationId));
  const regions = useQuery(catalogQuery('region', organizationId));
  const municipalities = useQuery(catalogQuery('municipality', organizationId));
  const icd = useQuery(icd10Query(icdSearch.trim()));

  const regionOptions = activeEntries(regions.data).filter((entry) =>
    entry.code.startsWith(`${country}-`),
  );
  const municipalityOptions = activeEntries(municipalities.data).filter((entry) => {
    const region = entry.meta?.regionCode;
    return typeof region === 'string' && regionCode ? region === regionCode : true;
  });
  const countryNames = useMemo(
    () => new Intl.DisplayNames(i18n.language, { type: 'region' }),
    [i18n.language],
  );

  const create = useMutation({
    mutationFn: patientsApi.create,
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: patientKeys.all });
      void navigate(`/patients/${saved.patient.id}`);
    },
    onError: (error) => {
      for (const [field, message] of Object.entries(fieldErrorsOf(error))) {
        setError(formFieldOf(field) as keyof FormValues, {
          type: 'server',
          message,
        });
      }
    },
  });

  const onSubmit = handleSubmit((values) => {
    // Minors need a legal guardian; the API enforces it too (`guardian_required`).
    if (guardianMissing) return;
    create.mutate(toBody(values) as CreatePatientBody);
  });

  const fieldError = (name: string): string | undefined =>
    (errors as Record<string, { message?: string } | undefined>)[name]?.message;
  const contactError = (index: number, name: keyof ContactValues): string | undefined =>
    errors.contacts?.[index]?.[name]?.message;

  return (
    <form onSubmit={onSubmit} noValidate className="mx-auto max-w-3xl space-y-4">
      <PageHeader title={t('new.title')} description={t('new.description')} />

      {locals.length > 1 ? (
        <Field label={t('new.organization')} error={fieldError('organizationId')}>
          {(props) => (
            <Select className="min-h-11" {...props} {...register('organizationId')}>
              <option value="" disabled>
                {t('new.choose')}
              </option>
              {locals.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : null}

      <Section step={1} title={t('new.sections.patient')}>
        <Field label={`${t('new.given_names')} *`} error={fieldError('givenNames')}>
          {(props) => (
            <Input className="min-h-11" autoComplete="off" {...props} {...register('givenNames')} />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`${t('new.father_family')} *`} error={fieldError('fatherFamily')}>
            {(props) => (
              <Input
                className="min-h-11"
                autoComplete="off"
                {...props}
                {...register('fatherFamily')}
              />
            )}
          </Field>
          <Field label={t('new.mother_family')} error={fieldError('motherFamily')}>
            {(props) => (
              <Input
                className="min-h-11"
                autoComplete="off"
                {...props}
                {...register('motherFamily')}
              />
            )}
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`${t('new.birth_date')} *`} error={fieldError('birthDate')}>
            {(props) => (
              <Controller
                control={control}
                name="birthDate"
                render={({ field }) => (
                  <DatePicker
                    {...props}
                    mode="date"
                    kind="birthdate"
                    className="min-h-11"
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              />
            )}
          </Field>
          <div className="grid gap-1.5">
            <Label id="sex-label">{`${t('new.sex')} *`}</Label>
            <Controller
              control={control}
              name="sex"
              render={({ field }) => (
                <div role="radiogroup" aria-labelledby="sex-label" className="flex gap-2">
                  {sexes.map((sex) => (
                    <Button
                      key={sex}
                      type="button"
                      role="radio"
                      aria-checked={field.value === sex}
                      variant={field.value === sex ? 'default' : 'outline'}
                      className="min-h-11 flex-1"
                      onClick={() => field.onChange(sex)}
                    >
                      {t(`sexes.${sex}`)}
                    </Button>
                  ))}
                </div>
              )}
            />
            {fieldError('sex') ? (
              <p className="text-xs text-destructive">{fieldError('sex')}</p>
            ) : null}
          </div>
        </div>
        {age ? (
          <p className="text-sm text-muted-foreground">
            {t('new.age', { years: age.years, months: age.months })} · {t('new.mrn_hint')}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">{t('new.mrn_hint')}</p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('new.identifier_type')} error={fieldError('identifierType')}>
            {(props) => (
              <Select className="min-h-11" {...props} {...register('identifierType')}>
                <option value="">{t('new.identifier_none')}</option>
                {IDENTIFIER_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(`identifier_types.${type}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('new.identifier_value')} error={fieldError('identifierValue')}>
            {(props) => (
              <Input className="min-h-11 font-mono" {...props} {...register('identifierValue')} />
            )}
          </Field>
        </div>
      </Section>

      <Section step={2} title={t('new.sections.diagnosis')}>
        <Input
          type="search"
          className="min-h-11"
          aria-label={t('new.icd_search')}
          placeholder={t('new.icd_search')}
          value={icdSearch}
          onChange={(event) => setIcdSearch(event.target.value)}
        />
        <div
          role="radiogroup"
          aria-label={t('new.sections.diagnosis')}
          className="grid gap-2 sm:grid-cols-2"
        >
          {(icd.data ?? []).slice(0, 12).map((entry) => {
            const on = icd10Code === entry.code;
            return (
              <button
                key={entry.code}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setValue('icd10Code', on ? '' : entry.code, { shouldDirty: true })}
                className={cn(
                  'min-h-11 rounded-md border px-3 py-2 text-left text-sm',
                  on ? 'border-2 border-primary bg-primary/10' : 'bg-card hover:bg-muted',
                )}
              >
                <span className="font-mono font-semibold">{entry.code}</span>{' '}
                {i18n.language.startsWith('es') && entry.descriptionEs
                  ? entry.descriptionEs
                  : entry.descriptionEn}
              </button>
            );
          })}
        </div>
        {fieldError('icd10Code') ? (
          <p className="text-xs text-destructive">{fieldError('icd10Code')}</p>
        ) : null}
        <Field label={t('new.side')} error={fieldError('side')}>
          {(props) => (
            <Select className="min-h-11" {...props} {...register('side')}>
              <option value="">{t('new.choose')}</option>
              {SIDES.map((side) => (
                <option key={side} value={side}>
                  {t(`sides.${side}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </Section>

      <Section step={3} title={t('new.sections.location')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('new.country')} error={fieldError('country')}>
            {(props) => (
              <Select
                className="min-h-11"
                {...props}
                {...register('country', {
                  onChange: () => {
                    setValue('regionCode', '');
                    setValue('municipalityCode', '');
                  },
                })}
              >
                {COUNTRIES.map((code) => (
                  <option key={code} value={code}>
                    {countryNames.of(code) ?? code}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('new.region')} error={fieldError('regionCode')}>
            {(props) => (
              <Select className="min-h-11" {...props} {...register('regionCode')}>
                <option value="">{t('new.choose')}</option>
                {regionOptions.map((entry) => (
                  <option key={entry.code} value={entry.code}>
                    {labelOf(entry.labels, i18n.language, entry.code)} ({entry.code})
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <Field label={t('new.municipality')} error={fieldError('municipalityCode')}>
          {(props) => (
            <Select className="min-h-11" {...props} {...register('municipalityCode')}>
              <option value="">{t('new.choose')}</option>
              {municipalityOptions.map((entry) => (
                <option key={entry.code} value={entry.code}>
                  {labelOf(entry.labels, i18n.language, entry.code)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('new.neighborhood')} error={fieldError('neighborhoodReference')}>
          {(props) => (
            <Input className="min-h-11" {...props} {...register('neighborhoodReference')} />
          )}
        </Field>
        <Field label={t('new.address')} error={fieldError('addressLine')}>
          {(props) => <Input className="min-h-11" {...props} {...register('addressLine')} />}
        </Field>
      </Section>

      <Section step={4} title={t('new.sections.contacts')}>
        <p className={cn('text-sm', minor ? 'font-semibold' : 'text-muted-foreground')}>
          {t('new.guardian_hint')}
        </p>
        {guardianMissing ? (
          <Alert variant={formState.submitCount > 0 ? 'destructive' : 'default'}>
            <AlertDescription>{t('new.guardian_required')}</AlertDescription>
          </Alert>
        ) : null}
        {contacts.fields.map((item, index) => {
          const contact = watchedContacts[index];
          return (
            <div key={item.id} className="grid gap-3 rounded-lg border p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label={`${t('new.relationship')} *`}
                  error={contactError(index, 'relationshipCode')}
                >
                  {(props) => (
                    <Select
                      className="min-h-11"
                      {...props}
                      {...register(`contacts.${index}.relationshipCode`)}
                    >
                      <option value="">{t('new.choose')}</option>
                      {activeEntries(relationships.data).map((entry) => (
                        <option key={entry.code} value={entry.code}>
                          {labelOf(entry.labels, i18n.language, entry.code)}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label={`${t('new.contact_name')} *`} error={contactError(index, 'name')}>
                  {(props) => (
                    <Input
                      className="min-h-11"
                      {...props}
                      {...register(`contacts.${index}.name`)}
                    />
                  )}
                </Field>
              </div>
              <Field label={t('new.phone')} error={contactError(index, 'phone')}>
                {(props) => (
                  <Input
                    type="tel"
                    inputMode="tel"
                    className="min-h-11 font-mono"
                    {...props}
                    {...register(`contacts.${index}.phone`)}
                  />
                )}
              </Field>
              <div className="flex flex-wrap gap-x-4">
                {(
                  [
                    ['whatsapp', t('new.whatsapp')],
                    ['isLegalGuardian', t('new.legal_guardian')],
                    ['isEmergency', t('new.emergency')],
                    ['livesWithPatient', t('new.lives_with')],
                    ['sameAddress', t('new.same_address')],
                  ] as const
                ).map(([name, label]) => (
                  <Controller
                    key={name}
                    control={control}
                    name={`contacts.${index}.${name}`}
                    render={({ field }) => (
                      <CheckField label={label} checked={field.value} onChange={field.onChange} />
                    )}
                  />
                ))}
              </div>
              {contact && !contact.phone.trim() ? (
                <p className="text-xs text-muted-foreground">{t('new.no_phone')}</p>
              ) : null}
              {contacts.fields.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-11 justify-self-end"
                  onClick={() => contacts.remove(index)}
                >
                  <Trash2 aria-hidden="true" />
                  {t('new.remove_contact')}
                </Button>
              ) : null}
            </div>
          );
        })}
        <Button
          type="button"
          variant="outline"
          className="min-h-11 justify-self-start"
          onClick={() => contacts.append(blankContact())}
        >
          <Plus aria-hidden="true" />
          {t('new.add_contact')}
        </Button>
      </Section>

      <Section step={5} title={t('new.sections.support')}>
        <div className="flex flex-wrap gap-x-4">
          {(
            [
              ['needsLodging', t('new.needs_lodging')],
              ['needsTransport', t('new.needs_transport')],
              ['needsFinancial', t('new.needs_financial')],
            ] as const
          ).map(([name, label]) => (
            <Controller
              key={name}
              control={control}
              name={name}
              render={({ field }) => (
                <CheckField label={label} checked={field.value} onChange={field.onChange} />
              )}
            />
          ))}
        </div>
        <Field label={t('new.support_notes')} error={fieldError('supportNotes')}>
          {(props) => <Textarea {...props} {...register('supportNotes')} />}
        </Field>
      </Section>

      <Section step={6} title={t('new.sections.photos')}>
        <p className="text-sm text-muted-foreground">{t('new.photos_hint')}</p>
      </Section>

      <Section step={7} title={t('new.sections.documents')}>
        <p className="text-sm text-muted-foreground">{t('new.documents_hint')}</p>
      </Section>

      <Section step={8} title={t('new.sections.program')}>
        <p className="text-sm text-muted-foreground">{t('new.program_hint')}</p>
        <Field label={`${t('new.next_what')} *`} error={fieldError('nextWhat')}>
          {(props) => (
            <Input className="min-h-11" maxLength={300} {...props} {...register('nextWhat')} />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`${t('new.next_specialty')} *`} error={fieldError('nextSpecialty')}>
            {(props) => (
              <Select className="min-h-11" {...props} {...register('nextSpecialty')}>
                <option value="">{t('new.choose')}</option>
                {activeEntries(specialties.data).map((entry) => (
                  <option key={entry.code} value={entry.code}>
                    {labelOf(entry.labels, i18n.language, entry.code)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('new.next_due')} error={fieldError('nextDue')}>
            {(props) => (
              <Controller
                control={control}
                name="nextDue"
                render={({ field }) => (
                  <DatePicker
                    {...props}
                    mode="date"
                    clearable
                    className="min-h-11"
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              />
            )}
          </Field>
        </div>
      </Section>

      <ErrorAlert error={create.error} />
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => void navigate('/patients')}
        >
          {t('common:actions.cancel')}
        </Button>
        <SubmitButton busy={create.isPending} className="min-h-11">
          {t('new.submit')}
        </SubmitButton>
      </div>
    </form>
  );
}
