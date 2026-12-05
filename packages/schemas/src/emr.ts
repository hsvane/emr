/**
 * Cleft Care EMR DTOs and request bodies (plan/14–17). Repositories map rows to these shapes;
 * routes serialize responses from them.
 */
import { type Static, type TLiteral, type TSchema, type TUnion, Type } from '@sinclair/typebox';

import { Id, NullableId, NullableString, NullableTimestamp, Timestamp } from './common.js';
import { AGE_GROUPS, CANDIDACY_STATUSES } from './emr-logic.js';
import { LocaleTag, TranslatableText } from './translation.js';

const Enum = <const T extends readonly string[]>(values: T) =>
  Type.Union(values.map((value) => Type.Literal(value))) as TUnion<TLiteral<T[number]>[]>;
const Nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);

/** `YYYY-MM-DD`. */
export const IsoDate = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
/** `HH:MM`. */
export const ClockTime = Type.String({ pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' });
export const Code = Type.String({ minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_.\\-]+$' });
export const LocalizedLabels = Type.Record(Type.String({ maxLength: 10 }), Type.String(), {
  description: 'Label per locale; `en` is always present.',
});
export type LocalizedLabels = Static<typeof LocalizedLabels>;

// --- organizations & catalogs (plan/14) -----------------------------------------------------

export const ORG_KINDS = ['local', 'partner'] as const;

export const Organization = Type.Object(
  {
    id: Id,
    name: Type.String(),
    kind: Enum(ORG_KINDS),
    country: Type.String(),
    cityMunicipalityCode: NullableString,
    timezone: Type.String(),
    defaultLocale: Type.String(),
    mrnPrefix: Type.String(),
    active: Type.Boolean(),
    /** For a local org: the partners linked to it. For a partner: the local orgs it sees. */
    linkedOrganizationIds: Type.Array(Id),
  },
  { $id: 'Organization' },
);
export type Organization = Static<typeof Organization>;

export const OrganizationBody = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 200 }),
    kind: Enum(ORG_KINDS),
    country: Type.String({ pattern: '^[A-Z]{2}$' }),
    cityMunicipalityCode: Type.Optional(Nullable(Code)),
    timezone: Type.String({ minLength: 1, maxLength: 64 }),
    defaultLocale: Type.String({ minLength: 2, maxLength: 10 }),
    mrnPrefix: Type.String({ pattern: '^[A-Z0-9]{2,8}$' }),
    active: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type OrganizationBody = Static<typeof OrganizationBody>;
export const UpdateOrganizationBody = Type.Partial(OrganizationBody, {
  additionalProperties: false,
});
export type UpdateOrganizationBody = Static<typeof UpdateOrganizationBody>;

export const OrganizationLinksBody = Type.Object(
  { organizationIds: Type.Array(Id, { maxItems: 100 }) },
  { additionalProperties: false },
);

export const OrganizationMember = Type.Object({
  userId: Id,
  name: Type.String(),
  email: Type.String(),
  roles: Type.Array(Type.String()),
  specialties: Type.Array(Type.String()),
});
export type OrganizationMember = Static<typeof OrganizationMember>;

export const EmrMe = Type.Object({
  /** Every organization in the caller's scope. */
  organizations: Type.Array(
    Type.Object({ id: Id, name: Type.String(), kind: Enum(ORG_KINDS), member: Type.Boolean() }),
  ),
  specialties: Type.Array(Type.String()),
  orgsAll: Type.Boolean(),
});
export type EmrMe = Static<typeof EmrMe>;

export const SpecialtiesBody = Type.Object(
  { specialties: Type.Array(Code, { maxItems: 32 }) },
  { additionalProperties: false },
);

export const CATALOGS = [
  'specialty',
  'hold_reason',
  'procedure',
  'relationship',
  'photo_view',
  'document_category',
  'screening_station',
  'region',
  'municipality',
  'not_operated_reason',
  'study_type',
] as const;
export type CatalogName = (typeof CATALOGS)[number];

export const CatalogEntry = Type.Object(
  {
    id: Id,
    catalog: Enum(CATALOGS),
    code: Type.String(),
    organizationId: NullableId,
    labels: LocalizedLabels,
    sort: Type.Integer(),
    active: Type.Boolean(),
    meta: Nullable(Type.Record(Type.String(), Type.Unknown())),
  },
  { $id: 'CatalogEntry' },
);
export type CatalogEntry = Static<typeof CatalogEntry>;

export const CatalogEntryBody = Type.Object(
  {
    code: Code,
    organizationId: Type.Optional(Nullable(Id)),
    labels: LocalizedLabels,
    sort: Type.Optional(Type.Integer()),
    active: Type.Optional(Type.Boolean()),
    meta: Type.Optional(Nullable(Type.Record(Type.String(), Type.Unknown()))),
  },
  { additionalProperties: false },
);
export type CatalogEntryBody = Static<typeof CatalogEntryBody>;
export const UpdateCatalogEntryBody = Type.Partial(
  Type.Omit(CatalogEntryBody, ['code', 'organizationId']),
  { additionalProperties: false },
);
export type UpdateCatalogEntryBody = Static<typeof UpdateCatalogEntryBody>;

export const Icd10Code = Type.Object({
  code: Type.String(),
  descriptionEn: Type.String(),
  descriptionEs: NullableString,
  billable: Type.Boolean(),
  programSubset: Type.Boolean(),
});
export type Icd10Code = Static<typeof Icd10Code>;

// --- patients (plan/15) ---------------------------------------------------------------------

export const SEXES = ['female', 'male', 'unknown'] as const;
export const IDENTIFIER_TYPES = [
  'ci',
  'birth_certificate',
  'passport',
  'ti',
  'cc',
  'other',
] as const;
export const CONDITION_STATUSES = ['pending', 'active', 'resolved'] as const;
export const SIDES = ['left', 'right', 'bilateral'] as const;
export const NEXT_STEP_STATUSES = ['open', 'done', 'cancelled'] as const;
export const ASSIGNEE_TYPES = ['user', 'external', 'unassigned'] as const;
export const NEXT_STEP_SOURCES = ['hold', 'protocol', 'discharge', 'manual'] as const;
export const PROVIDER_KINDS = [
  'health_post',
  'health_center',
  'public_doctor',
  'private_doctor',
] as const;
export const SMART_LISTS = [
  'active',
  'minors_ready',
  'on_hold',
  'next_step_overdue',
  'orthodontics',
  'speech_therapy',
  'out_of_town',
  'needs_support',
] as const;

export const CandidacyStatusSchema = Enum(CANDIDACY_STATUSES);

export const NextStep = Type.Object(
  {
    id: Id,
    patientId: Id,
    what: Type.String(),
    specialtyCode: Type.String(),
    assigneeType: Enum(ASSIGNEE_TYPES),
    assigneeUserId: NullableId,
    assigneeName: NullableString,
    externalProviderId: NullableId,
    dueDate: Nullable(IsoDate),
    overdue: Type.Boolean(),
    status: Enum(NEXT_STEP_STATUSES),
    createdFrom: Enum(NEXT_STEP_SOURCES),
    doneAt: NullableTimestamp,
    doneNote: NullableString,
    createdAt: Timestamp,
  },
  { $id: 'NextStep' },
);
export type NextStep = Static<typeof NextStep>;

export const NextStepBody = Type.Object(
  {
    what: Type.String({ minLength: 1, maxLength: 300 }),
    specialtyCode: Code,
    assigneeType: Type.Optional(Enum(ASSIGNEE_TYPES)),
    assigneeUserId: Type.Optional(Nullable(Id)),
    externalProviderId: Type.Optional(Nullable(Id)),
    dueDate: Type.Optional(Nullable(IsoDate)),
  },
  { additionalProperties: false },
);
export type NextStepBody = Static<typeof NextStepBody>;

export const UpdateNextStepBody = Type.Object(
  {
    status: Type.Optional(Enum(NEXT_STEP_STATUSES)),
    doneNote: Type.Optional(Type.String({ maxLength: 2000 })),
    dueDate: Type.Optional(Nullable(IsoDate)),
    what: Type.Optional(Type.String({ minLength: 1, maxLength: 300 })),
    /** Required when closing the patient's last open step (never lose track). */
    replacement: Type.Optional(NextStepBody),
  },
  { additionalProperties: false },
);
export type UpdateNextStepBody = Static<typeof UpdateNextStepBody>;

export const PatientContact = Type.Object({
  id: Id,
  relationshipCode: Type.String(),
  name: Type.String(),
  phone: NullableString,
  whatsapp: Type.Boolean(),
  email: NullableString,
  isLegalGuardian: Type.Boolean(),
  isEmergency: Type.Boolean(),
  livesWithPatient: Type.Boolean(),
  sameAddress: Type.Boolean(),
  whatsappOptedOutAt: NullableTimestamp,
});
export type PatientContact = Static<typeof PatientContact>;

export const PatientContactBody = Type.Object(
  {
    relationshipCode: Type.String({ minLength: 2, maxLength: 16 }),
    name: Type.String({ minLength: 1, maxLength: 200 }),
    phone: Type.Optional(Nullable(Type.String({ maxLength: 40 }))),
    whatsapp: Type.Optional(Type.Boolean()),
    email: Type.Optional(Nullable(Type.String({ format: 'email', maxLength: 320 }))),
    isLegalGuardian: Type.Optional(Type.Boolean()),
    isEmergency: Type.Optional(Type.Boolean()),
    livesWithPatient: Type.Optional(Type.Boolean()),
    sameAddress: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type PatientContactBody = Static<typeof PatientContactBody>;

export const PatientIdentifier = Type.Object({
  id: Id,
  type: Enum(IDENTIFIER_TYPES),
  country: Type.String(),
  value: Type.String(),
});
export const PatientIdentifierBody = Type.Object(
  {
    type: Enum(IDENTIFIER_TYPES),
    country: Type.String({ pattern: '^[A-Z]{2}$' }),
    value: Type.String({ minLength: 1, maxLength: 64 }),
  },
  { additionalProperties: false },
);
export type PatientIdentifierBody = Static<typeof PatientIdentifierBody>;

export const PatientCondition = Type.Object({
  id: Id,
  icd10Code: Type.String(),
  description: NullableString,
  side: Nullable(Enum(SIDES)),
  status: Enum(CONDITION_STATUSES),
  isCleftDiagnosis: Type.Boolean(),
  onsetDate: Nullable(IsoDate),
  notes: NullableString,
  notesLocale: NullableString,
});
export type PatientCondition = Static<typeof PatientCondition>;
export const PatientConditionBody = Type.Object(
  {
    icd10Code: Type.String({ minLength: 3, maxLength: 8 }),
    side: Type.Optional(Nullable(Enum(SIDES))),
    status: Type.Optional(Enum(CONDITION_STATUSES)),
    isCleftDiagnosis: Type.Optional(Type.Boolean()),
    onsetDate: Type.Optional(Nullable(IsoDate)),
    notes: Type.Optional(Nullable(Type.String({ maxLength: 4000 }))),
  },
  { additionalProperties: false },
);
export type PatientConditionBody = Static<typeof PatientConditionBody>;

export const PatientAllergy = Type.Object({
  id: Id,
  substance: Type.String(),
  reaction: NullableString,
  severity: Nullable(Enum(['mild', 'moderate', 'severe'] as const)),
  status: Enum(['active', 'inactive', 'resolved'] as const),
});
export const PatientAllergyBody = Type.Object(
  {
    substance: Type.String({ minLength: 1, maxLength: 200 }),
    reaction: Type.Optional(Nullable(Type.String({ maxLength: 300 }))),
    severity: Type.Optional(Nullable(Enum(['mild', 'moderate', 'severe'] as const))),
    status: Type.Optional(Enum(['active', 'inactive', 'resolved'] as const)),
  },
  { additionalProperties: false },
);
export type PatientAllergyBody = Static<typeof PatientAllergyBody>;

const PatientCore = {
  givenNames: Type.String({ minLength: 1, maxLength: 200 }),
  fatherFamily: Type.String({ minLength: 1, maxLength: 120 }),
  motherFamily: Type.Optional(Nullable(Type.String({ maxLength: 120 }))),
  nameUse: Type.Optional(Nullable(Type.String({ maxLength: 200 }))),
  birthDate: IsoDate,
  sex: Enum(SEXES),
  phone: Type.Optional(Nullable(Type.String({ maxLength: 40 }))),
  email: Type.Optional(Nullable(Type.String({ format: 'email', maxLength: 320 }))),
  preferredLocale: Type.Optional(Nullable(Type.String({ maxLength: 10 }))),
  interpreterNeeded: Type.Optional(Type.Boolean()),
  photoFileId: Type.Optional(Nullable(Id)),
  notes: Type.Optional(Nullable(Type.String({ maxLength: 8000 }))),
  country: Type.String({ pattern: '^[A-Z]{2}$' }),
  regionCode: Type.Optional(Nullable(Type.String({ maxLength: 16 }))),
  municipalityCode: Type.Optional(Nullable(Code)),
  /** City as typed when it is not in the municipality catalog (then `municipalityCode` is null). */
  cityName: Type.Optional(Nullable(Type.String({ maxLength: 200 }))),
  /** Town, community or locality, free text. */
  locality: Type.Optional(Nullable(Type.String({ maxLength: 200 }))),
  addressLine: Type.Optional(Nullable(Type.String({ maxLength: 300 }))),
  neighborhoodReference: Type.Optional(Nullable(Type.String({ maxLength: 300 }))),
  postalCode: Type.Optional(Nullable(Type.String({ maxLength: 20 }))),
  needsLodging: Type.Optional(Type.Boolean()),
  needsTransport: Type.Optional(Type.Boolean()),
  needsFinancial: Type.Optional(Type.Boolean()),
  supportNotes: Type.Optional(Nullable(Type.String({ maxLength: 2000 }))),
};

export const CreatePatientBody = Type.Object(
  {
    organizationId: Id,
    ...PatientCore,
    contacts: Type.Array(PatientContactBody, { maxItems: 20 }),
    identifiers: Type.Optional(Type.Array(PatientIdentifierBody, { maxItems: 10 })),
    cleftDiagnosis: Type.Optional(PatientConditionBody),
    /**
     * Optional: registration is done by non-clinical staff. Without one the service opens the
     * default first step (screening evaluation), so no active patient is left without a step.
     */
    nextStep: Type.Optional(NextStepBody),
  },
  { additionalProperties: false },
);
export type CreatePatientBody = Static<typeof CreatePatientBody>;

export const UpdatePatientBody = Type.Partial(Type.Object(PatientCore), {
  additionalProperties: false,
});
export type UpdatePatientBody = Static<typeof UpdatePatientBody>;

export const ContactsBody = Type.Object(
  { contacts: Type.Array(PatientContactBody, { maxItems: 20 }) },
  { additionalProperties: false },
);
export type ContactsBody = Static<typeof ContactsBody>;

export const SupportFlags = Type.Object({
  lodging: Type.Boolean(),
  transport: Type.Boolean(),
  financial: Type.Boolean(),
});

export const LastDone = Nullable(
  Type.Object({ text: Type.String(), kind: Type.String(), at: Timestamp }),
);

/** A row of the Patients table (screen 02). */
export const PatientSummary = Type.Object(
  {
    id: Id,
    organizationId: Id,
    mrn: Type.String(),
    displayName: Type.String(),
    birthDate: IsoDate,
    ageYears: Type.Integer(),
    ageMonths: Type.Integer(),
    ageGroup: Enum(AGE_GROUPS),
    sex: Enum(SEXES),
    cleftDiagnosis: Nullable(Type.Object({ code: Type.String(), side: Nullable(Enum(SIDES)) })),
    candidacyStatus: CandidacyStatusSchema,
    holdReasonCode: NullableString,
    nextStep: Nullable(NextStep),
    lastDone: LastDone,
    municipalityCode: NullableString,
    cityName: NullableString,
    outOfTown: Type.Boolean(),
    support: SupportFlags,
    guardian: Nullable(
      Type.Object({ name: Type.String(), phone: NullableString, whatsapp: Type.Boolean() }),
    ),
    photoUrl: NullableString,
  },
  { $id: 'PatientSummary' },
);
export type PatientSummary = Static<typeof PatientSummary>;

export const PatientListQuery = Type.Object({
  list: Type.Optional(Type.String({ maxLength: 80 })),
  q: Type.Optional(Type.String({ maxLength: 120 })),
  organizationId: Type.Optional(Id),
  specialty: Type.Optional(Code),
  ageGroup: Type.Optional(Enum(AGE_GROUPS)),
  status: Type.Optional(CandidacyStatusSchema),
  roundId: Type.Optional(Id),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200, default: 50 })),
  cursor: Type.Optional(Type.String({ maxLength: 512 })),
});
export type PatientListQuery = Static<typeof PatientListQuery>;

export const Patient = Type.Object(
  {
    id: Id,
    organizationId: Id,
    mrn: Type.String(),
    givenNames: Type.String(),
    fatherFamily: Type.String(),
    motherFamily: NullableString,
    family: Type.String(),
    nameUse: NullableString,
    displayName: Type.String(),
    birthDate: IsoDate,
    ageYears: Type.Integer(),
    ageMonths: Type.Integer(),
    ageGroup: Enum(AGE_GROUPS),
    sex: Enum(SEXES),
    phone: NullableString,
    email: NullableString,
    preferredLocale: NullableString,
    interpreterNeeded: Type.Boolean(),
    photoFileId: NullableId,
    photoUrl: NullableString,
    deceasedAt: NullableTimestamp,
    notes: NullableString,
    notesLocale: NullableString,
    country: Type.String(),
    regionCode: NullableString,
    municipalityCode: NullableString,
    cityName: NullableString,
    locality: NullableString,
    addressLine: NullableString,
    neighborhoodReference: NullableString,
    postalCode: NullableString,
    outOfTown: Type.Boolean(),
    support: SupportFlags,
    supportNotes: NullableString,
    candidacyStatus: CandidacyStatusSchema,
    holdReasonCode: NullableString,
    holdNotes: NullableString,
    createdAt: Timestamp,
    updatedAt: Timestamp,
  },
  { $id: 'Patient' },
);
export type Patient = Static<typeof Patient>;

export const PatientChart = Type.Object({
  patient: Type.Unsafe<Patient>({ $ref: 'Patient#' }),
  contacts: Type.Array(PatientContact),
  identifiers: Type.Array(PatientIdentifier),
  conditions: Type.Array(PatientCondition),
  allergies: Type.Array(PatientAllergy),
  activeMedications: Type.Array(
    Type.Object({ id: Id, medication: Type.String(), dose: Type.String() }),
  ),
  openNextSteps: Type.Array(Type.Unsafe<NextStep>({ $ref: 'NextStep#' })),
  lastDone: LastDone,
  latestWeight: Nullable(
    Type.Object({ value: Type.String(), unit: NullableString, at: Timestamp }),
  ),
  rounds: Type.Array(Type.Object({ id: Id, name: Type.String() })),
  /** Missing standard photo views and unsigned consents: a soft reminder, never a block. */
  suggestions: Type.Array(Type.String()),
  /** Specialties whose tabs the caller may edit. */
  editableSpecialties: Type.Array(Type.String()),
  canEditDemographics: Type.Boolean(),
});
export type PatientChart = Static<typeof PatientChart>;

export const PatientSaved = Type.Object({
  patient: Type.Unsafe<Patient>({ $ref: 'Patient#' }),
  /** Soft warnings (`no_phone`, `no_photo`…); saving was not blocked. */
  warnings: Type.Array(Type.String()),
});
export type PatientSaved = Static<typeof PatientSaved>;

export const CandidacyBody = Type.Object(
  {
    status: CandidacyStatusSchema,
    holdReasonCode: Type.Optional(Code),
    notes: Type.Optional(Type.String({ maxLength: 2000 })),
    roundId: Type.Optional(Id),
    /** Required for `on_hold` (product SPEC §6). */
    nextStep: Type.Optional(NextStepBody),
  },
  { additionalProperties: false },
);
export type CandidacyBody = Static<typeof CandidacyBody>;

export const CandidacyEvent = Type.Object({
  id: Id,
  status: CandidacyStatusSchema,
  holdReasonCode: NullableString,
  notes: NullableString,
  changedBy: NullableId,
  changedByName: NullableString,
  changedAt: Timestamp,
});

export const ExternalProvider = Type.Object({
  id: Id,
  organizationId: Id,
  name: Type.String(),
  kind: Enum(PROVIDER_KINDS),
  place: NullableString,
  phone: NullableString,
});
export type ExternalProvider = Static<typeof ExternalProvider>;
export const ExternalProviderBody = Type.Object(
  {
    organizationId: Id,
    name: Type.String({ minLength: 1, maxLength: 200 }),
    kind: Enum(PROVIDER_KINDS),
    place: Type.Optional(Nullable(Type.String({ maxLength: 200 }))),
    phone: Type.Optional(Nullable(Type.String({ maxLength: 40 }))),
  },
  { additionalProperties: false },
);
export type ExternalProviderBody = Static<typeof ExternalProviderBody>;

export const SavedList = Type.Object({
  id: Id,
  organizationId: Id,
  name: Type.String(),
  shared: Type.Boolean(),
  filter: Type.Record(Type.String(), Type.Unknown()),
});
export type SavedList = Static<typeof SavedList>;
export const SavedListBody = Type.Object(
  {
    organizationId: Id,
    name: Type.String({ minLength: 1, maxLength: 120 }),
    shared: Type.Optional(Type.Boolean()),
    filter: Type.Record(Type.String(), Type.Unknown()),
  },
  { additionalProperties: false },
);
export type SavedListBody = Static<typeof SavedListBody>;

// --- clinical (plan/15) ---------------------------------------------------------------------

export const NOTE_TYPES = ['evaluation', 'progress', 'procedure', 'other'] as const;
export const MEDIA_SESSIONS = [
  'registration',
  'screening',
  'pre_op',
  'post_op',
  'feeding',
  'speech',
] as const;

export const ClinicalNote = Type.Object({
  id: Id,
  patientId: Id,
  specialtyCode: Type.String(),
  authorId: NullableId,
  authorName: NullableString,
  noteType: Enum(NOTE_TYPES),
  title: NullableString,
  /** The original, or with `?translate=` the original plus its translations (spec §15.4). */
  body: Type.Union([Type.String(), TranslatableText]),
  bodyLocale: NullableString,
  encounterDate: IsoDate,
  roundId: NullableId,
  /**
   * The professional who saw the patient, as typed (any specialty; required with `other`, and
   * asked for in the Screening section, where the author is often a shared volunteer user).
   * `specialtyLabel` only on `specialtyCode = "other"` (`OTHER_SPECIALTY`).
   */
  specialistName: NullableString,
  specialtyLabel: NullableString,
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type ClinicalNote = Static<typeof ClinicalNote>;
export const ClinicalNoteBody = Type.Object(
  {
    specialtyCode: Code,
    noteType: Type.Optional(Enum(NOTE_TYPES)),
    title: Type.Optional(Nullable(Type.String({ maxLength: 200 }))),
    body: Type.String({ minLength: 1, maxLength: 20000 }),
    encounterDate: Type.Optional(IsoDate),
    roundId: Type.Optional(Nullable(Id)),
    /** `specialistName`: required with `specialtyCode: "other"`, optional otherwise. `specialtyLabel`: only with `other`. */
    specialistName: Type.Optional(Nullable(Type.String({ maxLength: 200 }))),
    specialtyLabel: Type.Optional(Nullable(Type.String({ maxLength: 200 }))),
  },
  { additionalProperties: false },
);
export type ClinicalNoteBody = Static<typeof ClinicalNoteBody>;
export const UpdateClinicalNoteBody = Type.Partial(
  Type.Omit(ClinicalNoteBody, ['specialtyCode', 'roundId']),
  { additionalProperties: false },
);
export type UpdateClinicalNoteBody = Static<typeof UpdateClinicalNoteBody>;

export const ObservationDto = Type.Object({
  id: Id,
  code: Type.String(),
  value: Type.String(),
  unit: NullableString,
  specialtyCode: Type.String(),
  effectiveAt: Timestamp,
  roundId: NullableId,
});
export type ObservationDto = Static<typeof ObservationDto>;
export const ObservationBody = Type.Object(
  {
    code: Type.String({ minLength: 1, maxLength: 16 }),
    value: Type.String({ minLength: 1, maxLength: 64 }),
    unit: Type.Optional(Nullable(Type.String({ maxLength: 16 }))),
    specialtyCode: Code,
    effectiveAt: Type.Optional(Timestamp),
    roundId: Type.Optional(Nullable(Id)),
  },
  { additionalProperties: false },
);
export type ObservationBody = Static<typeof ObservationBody>;

export const Prescription = Type.Object({
  id: Id,
  specialtyCode: Type.String(),
  prescriberId: NullableId,
  prescriberName: NullableString,
  medication: Type.String(),
  dose: Type.String(),
  duration: NullableString,
  status: Enum(['active', 'ended'] as const),
  prescribedOn: IsoDate,
  notes: NullableString,
});
export type Prescription = Static<typeof Prescription>;
export const PrescriptionBody = Type.Object(
  {
    specialtyCode: Code,
    medication: Type.String({ minLength: 1, maxLength: 200 }),
    dose: Type.String({ minLength: 1, maxLength: 200 }),
    duration: Type.Optional(Nullable(Type.String({ maxLength: 100 }))),
    prescribedOn: Type.Optional(IsoDate),
    notes: Type.Optional(Nullable(Type.String({ maxLength: 2000 }))),
  },
  { additionalProperties: false },
);
export type PrescriptionBody = Static<typeof PrescriptionBody>;
export const UpdatePrescriptionBody = Type.Object(
  {
    status: Type.Optional(Enum(['active', 'ended'] as const)),
    notes: Type.Optional(Nullable(Type.String({ maxLength: 2000 }))),
  },
  { additionalProperties: false },
);
export type UpdatePrescriptionBody = Static<typeof UpdatePrescriptionBody>;

export const Study = Type.Object({
  id: Id,
  kind: Enum(['file', 'link', 'physical'] as const),
  fileId: NullableId,
  fileUrl: NullableString,
  url: NullableString,
  physicalLocation: NullableString,
  studyType: Type.String(),
  specialtyCode: Type.String(),
  studyDate: IsoDate,
  notes: NullableString,
  createdAt: Timestamp,
});
export type Study = Static<typeof Study>;
export const StudyBody = Type.Object(
  {
    kind: Enum(['file', 'link', 'physical'] as const),
    fileId: Type.Optional(Nullable(Id)),
    url: Type.Optional(Nullable(Type.String({ format: 'uri', maxLength: 2048 }))),
    physicalLocation: Type.Optional(Nullable(Type.String({ maxLength: 300 }))),
    studyType: Type.String({ minLength: 1, maxLength: 120 }),
    specialtyCode: Code,
    studyDate: IsoDate,
    notes: Type.Optional(Nullable(Type.String({ maxLength: 2000 }))),
  },
  { additionalProperties: false },
);
export type StudyBody = Static<typeof StudyBody>;

export const PatientMedia = Type.Object({
  id: Id,
  fileId: Id,
  url: NullableString,
  mime: Type.String(),
  kind: Enum(['photo', 'video'] as const),
  viewCode: NullableString,
  session: Enum(MEDIA_SESSIONS),
  roundId: NullableId,
  takenAt: Timestamp,
});
export type PatientMedia = Static<typeof PatientMedia>;
export const PatientMediaBody = Type.Object(
  {
    fileId: Id,
    viewCode: Type.Optional(Nullable(Code)),
    session: Enum(MEDIA_SESSIONS),
    roundId: Type.Optional(Nullable(Id)),
    takenAt: Type.Optional(Timestamp),
  },
  { additionalProperties: false },
);
export type PatientMediaBody = Static<typeof PatientMediaBody>;

export const Consent = Type.Object({
  id: Id,
  type: Enum(['surgery', 'photo_data_use'] as const),
  fileId: NullableId,
  fileUrl: NullableString,
  signedByContactId: NullableId,
  signedAt: Timestamp,
  roundId: NullableId,
});
export type Consent = Static<typeof Consent>;
export const ConsentBody = Type.Object(
  {
    type: Enum(['surgery', 'photo_data_use'] as const),
    fileId: Type.Optional(Nullable(Id)),
    signedByContactId: Type.Optional(Nullable(Id)),
    signedAt: Type.Optional(Timestamp),
    roundId: Type.Optional(Nullable(Id)),
  },
  { additionalProperties: false },
);
export type ConsentBody = Static<typeof ConsentBody>;

export const ClinicalListQuery = Type.Object({
  specialty: Type.Optional(Code),
  translate: Type.Optional(LocaleTag),
});

export const TIMELINE_KINDS = [
  'note',
  'vitals',
  'study',
  'prescription',
  'status',
  'step',
] as const;
export const TimelineEntry = Type.Object({
  id: Id,
  kind: Enum(TIMELINE_KINDS),
  at: Timestamp,
  specialtyCode: NullableString,
  title: Type.String(),
  detail: NullableString,
  actorName: NullableString,
});
export type TimelineEntry = Static<typeof TimelineEntry>;
