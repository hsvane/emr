/**
 * General data of a patient (demographics, where they live, guardian and contacts, social
 * support), edited from the Screening section: the Registration and Supervisor stations.
 * Saves the demographics (`PATCH /v1/patients/:id`) and then the contacts (`PUT …/contacts`).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ageOn, SEXES, type PatientChart } from '@mjolnir/schemas';

import { DatePicker } from '@/components/date-picker';
import { ErrorAlert, Field } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { chartKeys } from '@/features/chart/api';
import { activeEntries, catalogQuery, labelOf } from '@/features/emr/api';
import { CityInput } from '@/features/patients/city-input';
import { api } from '@/lib/api';
import { todayIso } from '@/lib/format';
import { request } from '@/lib/request';

interface ContactRow {
  relationshipCode: string;
  name: string;
  phone: string;
  whatsapp: boolean;
  isLegalGuardian: boolean;
  isEmergency: boolean;
  livesWithPatient: boolean;
  sameAddress: boolean;
}

const blankContact = (): ContactRow => ({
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

function Check({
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

export function GeneralDataForm({
  chart,
  onSaved,
}: {
  chart: PatientChart;
  /** After both requests succeeded (the station is then covered). */
  onSaved?: () => void;
}) {
  const { t, i18n } = useTranslation('patients');
  const { t: ts } = useTranslation('screening');
  const queryClient = useQueryClient();
  const patient = chart.patient;
  const organizationId = patient.organizationId;

  const [givenNames, setGivenNames] = useState(patient.givenNames);
  const [fatherFamily, setFatherFamily] = useState(patient.fatherFamily);
  const [motherFamily, setMotherFamily] = useState(patient.motherFamily ?? '');
  const [birthDate, setBirthDate] = useState(patient.birthDate);
  const [sex, setSex] = useState(patient.sex);
  const [regionCode, setRegionCode] = useState(patient.regionCode ?? '');
  const [city, setCity] = useState({
    code: patient.municipalityCode ?? '',
    name: patient.cityName ?? '',
  });
  const [locality, setLocality] = useState(patient.locality ?? '');
  const [neighborhood, setNeighborhood] = useState(patient.neighborhoodReference ?? '');
  const [addressLine, setAddressLine] = useState(patient.addressLine ?? '');
  const [needsLodging, setNeedsLodging] = useState(patient.support.lodging);
  const [needsTransport, setNeedsTransport] = useState(patient.support.transport);
  const [needsFinancial, setNeedsFinancial] = useState(patient.support.financial);
  const [supportNotes, setSupportNotes] = useState(patient.supportNotes ?? '');
  const [contacts, setContacts] = useState<ContactRow[]>(
    chart.contacts.length > 0
      ? chart.contacts.map((c) => ({
          relationshipCode: c.relationshipCode,
          name: c.name,
          phone: c.phone ?? '',
          whatsapp: c.whatsapp,
          isLegalGuardian: c.isLegalGuardian,
          isEmergency: c.isEmergency,
          livesWithPatient: c.livesWithPatient,
          sameAddress: c.sameAddress,
        }))
      : [{ ...blankContact(), isLegalGuardian: true }],
  );
  const [saved, setSaved] = useState(false);

  const relationships = useQuery(catalogQuery('relationship', organizationId));
  const regions = useQuery(catalogQuery('region', organizationId));
  const municipalities = useQuery(catalogQuery('municipality', organizationId));
  const regionOptions = activeEntries(regions.data).filter((entry) =>
    entry.code.startsWith(`${patient.country}-`),
  );
  const municipalityOptions = activeEntries(municipalities.data).filter((entry) => {
    const region = entry.meta?.regionCode;
    return typeof region === 'string' && regionCode ? region === regionCode : true;
  });

  const minor = useMemo(() => {
    try {
      return birthDate ? ageOn(birthDate, todayIso()).years < 18 : false;
    } catch {
      return false;
    }
  }, [birthDate]);
  const filledContacts = contacts.filter((c) => c.name.trim() || c.relationshipCode);
  const guardianMissing = minor && !filledContacts.some((c) => c.isLegalGuardian);

  // One legal guardian: ticking one unticks the others (the last one ticked wins).
  const setContact = (index: number, patch: Partial<ContactRow>) =>
    setContacts((rows) =>
      rows.map((row, i) =>
        i === index
          ? { ...row, ...patch }
          : patch.isLegalGuardian
            ? { ...row, isLegalGuardian: false }
            : row,
      ),
    );

  const save = useMutation({
    mutationFn: async () => {
      await request(
        api.PATCH('/v1/patients/{id}', {
          params: { path: { id: patient.id } },
          body: {
            givenNames: givenNames.trim(),
            fatherFamily: fatherFamily.trim(),
            motherFamily: orNull(motherFamily),
            birthDate,
            sex,
            country: patient.country,
            regionCode: orNull(regionCode),
            municipalityCode: orNull(city.code),
            cityName: city.code ? null : orNull(city.name),
            locality: orNull(locality),
            neighborhoodReference: orNull(neighborhood),
            addressLine: orNull(addressLine),
            needsLodging,
            needsTransport,
            needsFinancial,
            supportNotes: orNull(supportNotes),
          },
        }),
      );
      await request(
        api.PUT('/v1/patients/{id}/contacts', {
          params: { path: { id: patient.id } },
          body: {
            contacts: filledContacts.map((c) => ({
              relationshipCode: c.relationshipCode,
              name: c.name.trim(),
              phone: orNull(c.phone),
              whatsapp: c.whatsapp,
              isLegalGuardian: c.isLegalGuardian,
              isEmergency: c.isEmergency,
              livesWithPatient: c.livesWithPatient,
              sameAddress: c.sameAddress,
            })),
          },
        }),
      );
    },
    onSuccess: async () => {
      setSaved(true);
      await queryClient.invalidateQueries({ queryKey: chartKeys.all(patient.id) });
      onSaved?.();
    },
  });

  const canSave =
    !guardianMissing && givenNames.trim() !== '' && fatherFamily.trim() !== '' && birthDate !== '';

  if (!chart.canEditDemographics) {
    return <p className="text-sm text-muted-foreground">{ts('section.view_only')}</p>;
  }

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        setSaved(false);
        if (canSave) save.mutate();
      }}
    >
      <fieldset className="grid gap-4 rounded-lg border p-3">
        <legend className="px-1 text-sm font-semibold">{t('new.sections.patient')}</legend>
        <Field label={`${t('new.given_names')} *`}>
          {(props) => (
            <Input
              {...props}
              className="min-h-11"
              value={givenNames}
              onChange={(e) => setGivenNames(e.target.value)}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`${t('new.father_family')} *`}>
            {(props) => (
              <Input
                {...props}
                className="min-h-11"
                value={fatherFamily}
                onChange={(e) => setFatherFamily(e.target.value)}
              />
            )}
          </Field>
          <Field label={t('new.mother_family')}>
            {(props) => (
              <Input
                {...props}
                className="min-h-11"
                value={motherFamily}
                onChange={(e) => setMotherFamily(e.target.value)}
              />
            )}
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`${t('new.birth_date')} *`}>
            {(props) => (
              <DatePicker
                id={props.id}
                mode="date"
                kind="birthdate"
                className="min-h-11"
                value={birthDate}
                onChange={setBirthDate}
              />
            )}
          </Field>
          <div className="grid gap-1.5">
            <Label id="general-sex">{`${t('new.sex')} *`}</Label>
            <div role="radiogroup" aria-labelledby="general-sex" className="flex gap-2">
              {SEXES.map((value) => (
                <Button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={sex === value}
                  variant={sex === value ? 'default' : 'outline'}
                  className="min-h-11 flex-1"
                  onClick={() => setSex(value)}
                >
                  {t(`sexes.${value}`)}
                </Button>
              ))}
            </div>
          </div>
        </div>
      </fieldset>

      <fieldset className="grid gap-4 rounded-lg border p-3">
        <legend className="px-1 text-sm font-semibold">{t('new.sections.location')}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('new.region')}>
            {(props) => (
              <Select
                {...props}
                className="min-h-11"
                value={regionCode}
                onChange={(e) => {
                  setRegionCode(e.target.value);
                  setCity({ code: '', name: city.name });
                }}
              >
                <option value="">{t('new.choose')}</option>
                {regionOptions.map((entry) => (
                  <option key={entry.code} value={entry.code}>
                    {labelOf(entry.labels, i18n.language, entry.code)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('new.municipality')}>
            {(props) => (
              <CityInput
                id={props.id}
                value={city}
                options={municipalityOptions}
                locale={i18n.language}
                onChange={setCity}
              />
            )}
          </Field>
          <Field label={t('new.locality')}>
            {(props) => (
              <Input
                {...props}
                className="min-h-11"
                maxLength={200}
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Field label={t('new.neighborhood')}>
          {(props) => (
            <Input
              {...props}
              className="min-h-11"
              value={neighborhood}
              onChange={(e) => setNeighborhood(e.target.value)}
            />
          )}
        </Field>
        <Field label={t('new.address')}>
          {(props) => (
            <Input
              {...props}
              className="min-h-11"
              value={addressLine}
              onChange={(e) => setAddressLine(e.target.value)}
            />
          )}
        </Field>
      </fieldset>

      <fieldset className="grid gap-3 rounded-lg border p-3">
        <legend className="px-1 text-sm font-semibold">{t('new.sections.contacts')}</legend>
        {guardianMissing ? (
          <Alert variant="destructive">
            <AlertDescription>{t('new.guardian_required')}</AlertDescription>
          </Alert>
        ) : null}
        {contacts.map((contact, index) => (
          <div key={index} className="grid gap-3 rounded-md border p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={`${t('new.relationship')} *`}>
                {(props) => (
                  <Select
                    {...props}
                    className="min-h-11"
                    value={contact.relationshipCode}
                    onChange={(e) => setContact(index, { relationshipCode: e.target.value })}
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
              <Field label={`${t('new.contact_name')} *`}>
                {(props) => (
                  <Input
                    {...props}
                    className="min-h-11"
                    value={contact.name}
                    onChange={(e) => setContact(index, { name: e.target.value })}
                  />
                )}
              </Field>
            </div>
            <Field label={t('new.phone')}>
              {(props) => (
                <Input
                  {...props}
                  type="tel"
                  inputMode="tel"
                  className="min-h-11 font-mono"
                  value={contact.phone}
                  onChange={(e) => setContact(index, { phone: e.target.value })}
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
                <Check
                  key={name}
                  label={label}
                  checked={contact[name]}
                  onChange={(value) => setContact(index, { [name]: value })}
                />
              ))}
            </div>
            {contacts.length > 1 ? (
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 justify-self-end"
                onClick={() => setContacts((rows) => rows.filter((_, i) => i !== index))}
              >
                <Trash2 aria-hidden="true" />
                {t('new.remove_contact')}
              </Button>
            ) : null}
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          className="min-h-11 justify-self-start"
          onClick={() => setContacts((rows) => [...rows, blankContact()])}
        >
          <Plus aria-hidden="true" />
          {t('new.add_contact')}
        </Button>
      </fieldset>

      <fieldset className="grid gap-3 rounded-lg border p-3">
        <legend className="px-1 text-sm font-semibold">{t('new.sections.support')}</legend>
        <div className="flex flex-wrap gap-x-4">
          <Check label={t('new.needs_lodging')} checked={needsLodging} onChange={setNeedsLodging} />
          <Check
            label={t('new.needs_transport')}
            checked={needsTransport}
            onChange={setNeedsTransport}
          />
          <Check
            label={t('new.needs_financial')}
            checked={needsFinancial}
            onChange={setNeedsFinancial}
          />
        </div>
        <Field label={t('new.support_notes')}>
          {(props) => (
            <Textarea
              {...props}
              value={supportNotes}
              onChange={(e) => setSupportNotes(e.target.value)}
            />
          )}
        </Field>
      </fieldset>

      <ErrorAlert error={save.error} />
      {saved && !save.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {ts('section.saved')}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" className="min-h-11" disabled={!canSave || save.isPending}>
          {ts('section.save')}
        </Button>
      </div>
    </form>
  );
}
