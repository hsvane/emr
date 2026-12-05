/** New patient: the mobile-first registration form (plan/15, wireframe "Registration"). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Controller, useFieldArray, useForm, type Resolver } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';

import { ageOn, CreatePatientBody, IDENTIFIER_TYPES, SEXES } from '@mjolnir/schemas';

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
import { CityInput } from './city-input';
import { activeEntries, catalogQuery, labelOf, organizationsQuery } from '../emr/api.js';
import { useOrg } from '../emr/org-context.js';
import { roundQuery } from '../rounds/api.js';
import { screeningApi } from '../screening/api.js';
import { useDeviceRound } from '../screening/device.js';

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
  country: string;
  regionCode: string;
  municipalityCode: string;
  cityName: string;
  locality: string;
  neighborhoodReference: string;
  addressLine: string;
  contacts: ContactValues[];
  needsLodging: boolean;
  needsTransport: boolean;
  needsFinancial: boolean;
  supportNotes: string;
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

/**
 * The API body of a form state; blank optionals become absent or null. Registration is done by
 * non-clinical staff, so it sends no diagnosis and no next step: the API opens the default first
 * step (screening evaluation) and the clinical team completes the rest from the chart.
 */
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
    cityName: values.municipalityCode ? null : orNull(values.cityName),
    locality: orNull(values.locality),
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
  };
}

/** API field (dotted path) → form field name. */
function formFieldOf(field: string): string {
  const map: Record<string, string> = {
    'identifiers.0.value': 'identifierValue',
    'identifiers.0.type': 'identifierType',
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
  const { organizations, defaultOrganizationId } = useOrg();
  const locals = organizations.filter((org) => org.kind === 'local');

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
      country: 'BO',
      regionCode: '',
      municipalityCode: '',
      cityName: '',
      locality: '',
      neighborhoodReference: '',
      addressLine: '',
      // The first contact starts as the legal guardian (the usual case: a parent registers).
      contacts: [{ ...blankContact(), isLegalGuardian: true }],
      needsLodging: false,
      needsTransport: false,
      needsFinancial: false,
      supportNotes: '',
    },
  });
  const { control, register, handleSubmit, setError, setValue, watch, formState } = form;
  const { errors } = formState;
  const contacts = useFieldArray({ control, name: 'contacts' });

  const organizationId = watch('organizationId') || defaultOrganizationId || undefined;
  const birthDate = watch('birthDate');
  const country = watch('country');
  const regionCode = watch('regionCode');
  const cityValue = { code: watch('municipalityCode'), name: watch('cityName') };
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
  const regions = useQuery(catalogQuery('region', organizationId));
  const municipalities = useQuery(catalogQuery('municipality', organizationId));

  // Opened from a round (`?roundId=`), else the round this device works on in Screening: the
  // patient belongs to the round's organization and the address starts at the round's city
  // (the organization's city when the round has none; country and region follow from it).
  const [searchParams] = useSearchParams();
  const [deviceRoundId] = useDeviceRound();
  const roundId = searchParams.get('roundId');
  const cardCode = searchParams.get('card');
  const prefillRoundId = roundId ?? deviceRoundId;
  const prefillRound = useQuery({
    ...roundQuery(prefillRoundId ?? ''),
    enabled: Boolean(prefillRoundId),
  });
  const orgs = useQuery(organizationsQuery());
  // A closed round only prefills when it was named explicitly.
  const round =
    prefillRound.data && (roundId || prefillRound.data.status !== 'closed')
      ? prefillRound.data
      : undefined;
  const roundCity = round
    ? (round.cityMunicipalityCode ??
      orgs.data?.find((org) => org.id === round.organizationId)?.cityMunicipalityCode ??
      null)
    : null;
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current || !round) return;
    if (!round.cityMunicipalityCode && !orgs.data) return;
    const city = roundCity;
    if (organizationId !== round.organizationId) {
      setValue('organizationId', round.organizationId);
      if (!city) prefilled.current = true;
      return;
    }
    if (!city) {
      prefilled.current = true;
      return;
    }
    if (!municipalities.data) return;
    prefilled.current = true;
    const entry = municipalities.data.find((e) => e.code === city);
    const region = typeof entry?.meta?.regionCode === 'string' ? entry.meta.regionCode : '';
    if (region) {
      setValue('country', region.split('-')[0] ?? 'BO');
      setValue('regionCode', region);
    }
    setValue('municipalityCode', city);
  }, [round, roundCity, orgs.data, organizationId, municipalities.data, setValue]);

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
      // Opened from the Screening section with a QR card: the patient joins the screening with
      // it. A refused card (already in use) is shown there, where it can be linked again.
      if (roundId && cardCode) {
        await screeningApi.arrive(roundId, saved.patient.id, cardCode).catch(() => undefined);
        void navigate(`/screening/${roundId}/patients/${saved.patient.id}`);
        return;
      }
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
    if (guardianMissing) {
      document
        .getElementById('guardian-required')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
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

      <Section step={2} title={t('new.sections.location')}>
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
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('new.municipality')} error={fieldError('municipalityCode')}>
            {(props) => (
              <CityInput
                id={props.id}
                value={cityValue}
                options={municipalityOptions}
                locale={i18n.language}
                onChange={(city) => {
                  setValue('municipalityCode', city.code);
                  setValue('cityName', city.name);
                }}
              />
            )}
          </Field>
          <Field label={t('new.locality')} error={fieldError('locality')}>
            {(props) => (
              <Input className="min-h-11" maxLength={200} {...props} {...register('locality')} />
            )}
          </Field>
        </div>
        <Field label={t('new.neighborhood')} error={fieldError('neighborhoodReference')}>
          {(props) => (
            <Input className="min-h-11" {...props} {...register('neighborhoodReference')} />
          )}
        </Field>
        <Field label={t('new.address')} error={fieldError('addressLine')}>
          {(props) => <Input className="min-h-11" {...props} {...register('addressLine')} />}
        </Field>
      </Section>

      <Section step={3} title={t('new.sections.contacts')}>
        <p className={cn('text-sm', minor ? 'font-semibold' : 'text-muted-foreground')}>
          {t('new.guardian_hint')}
        </p>
        {guardianMissing ? (
          <Alert
            id="guardian-required"
            variant={formState.submitCount > 0 ? 'destructive' : 'default'}
          >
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
                      <CheckField
                        label={label}
                        checked={field.value}
                        onChange={(value) => {
                          // One legal guardian: the last one ticked wins.
                          if (name === 'isLegalGuardian' && value) {
                            contacts.fields.forEach((_, other) => {
                              if (other !== index)
                                setValue(`contacts.${other}.isLegalGuardian`, false);
                            });
                          }
                          field.onChange(value);
                        }}
                      />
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

      <Section step={4} title={t('new.sections.support')}>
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

      <p className="text-sm text-muted-foreground">{t('new.clinical_later')}</p>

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
