/**
 * Patients and their chart (plan/15, product DATA-MODEL §3–§5, FHIR US Core mapping in
 * `docs/product/requirements/patient-data.md`). Every table carries `organization_id`,
 * denormalized from the patient, so the org scope filters without joins.
 * `round_id` columns are plain ids (no foreign key) to keep this module independent of rounds.
 */
import { organizations } from './emr-orgs.js';
import { files } from './files.js';
import { users } from './users.js';
import { t } from '../../dsl/index.js';
import { translatable } from '../../translatable.js';

export const CANDIDACY_STATUSES = [
  'candidate',
  'on_hold',
  'ready',
  'scheduled',
  'operated',
] as const;

const orgRef = () =>
  t
    .uuidRef('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'restrict' });

const patientRef = () =>
  t
    .uuidRef('patient_id')
    .notNull()
    .references(() => patients.id, { onDelete: 'cascade' });

const timestamps = () => ({
  createdAt: t.timestamp('created_at').notNull().defaultNow(),
  updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
});

/** FHIR Patient. Age and age group are computed on read, never stored. */
export const patients = t.table(
  'patients',
  {
    id: t.id(),
    organizationId: orgRef(),
    /** Medical record number, generated: `<org prefix>-<year>-<seq>`. */
    mrn: t.text('mrn', { length: 32 }).notNull(),
    givenNames: t.text('given_names', { length: 200 }).notNull(),
    fatherFamily: t.text('father_family', { length: 120 }).notNull(),
    motherFamily: t.text('mother_family', { length: 120 }),
    /** Full family name (`name.family`); both surnames go in the HL7 extensions on export. */
    family: t.text('family', { length: 250 }).notNull(),
    nameUse: t.text('name_use', { length: 200 }),
    /** `YYYY-MM-DD`. */
    birthDate: t.text('birth_date', { length: 10 }).notNull(),
    sex: t.enum('sex', ['female', 'male', 'unknown']).notNull(),
    phone: t.text('phone', { length: 40 }),
    email: t.text('email', { length: 320 }),
    preferredLocale: t.text('preferred_locale', { length: 10 }),
    interpreterNeeded: t.boolean('interpreter_needed').notNull().default(false),
    photoFileId: t.uuidRef('photo_file_id').references(() => files.id, { onDelete: 'set null' }),
    deceasedAt: t.timestamp('deceased_at'),
    ...translatable('notes', 'notes'),
    // Address (FHIR Patient.address; ISO 3166-2 regions, municipality from the catalog).
    country: t.text('country', { length: 2 }).notNull(),
    regionCode: t.text('region_code', { length: 16 }),
    municipalityCode: t.text('municipality_code', { length: 64 }),
    /** FHIR `address.city` as typed when the city is not in the municipality catalog. */
    cityName: t.text('city_name', { length: 200 }),
    /** Town, community or locality within the municipality (FHIR `address.district`), free text. */
    locality: t.text('locality', { length: 200 }),
    addressLine: t.text('address_line', { length: 300 }),
    neighborhoodReference: t.text('neighborhood_reference', { length: 300 }),
    postalCode: t.text('postal_code', { length: 20 }),
    // Social support (product SPEC §16).
    needsLodging: t.boolean('needs_lodging').notNull().default(false),
    needsTransport: t.boolean('needs_transport').notNull().default(false),
    needsFinancial: t.boolean('needs_financial').notNull().default(false),
    supportNotes: t.text('support_notes'),
    // Program (product SPEC §6); history in `candidacy_events`.
    candidacyStatus: t.enum('candidacy_status', CANDIDACY_STATUSES).notNull(),
    holdReasonCode: t.text('hold_reason_code', { length: 64 }),
    holdNotes: t.text('hold_notes'),
    createdBy: t.uuidRef('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: t.uuidRef('updated_by').references(() => users.id, { onDelete: 'set null' }),
    deletedAt: t.timestamp('deleted_at'),
    ...timestamps(),
  },
  (cols) => [
    t.unique('patients_mrn_uq').on(cols.mrn),
    t.index('patients_org_status_idx').on(cols.organizationId, cols.candidacyStatus),
    t.index('patients_org_family_idx').on(cols.organizationId, cols.family),
  ],
);

/** Secondary identifiers (CI, birth certificate, passport…); the MRN is the primary one. */
export const patientIdentifiers = t.table(
  'patient_identifiers',
  {
    id: t.id(),
    organizationId: orgRef(),
    patientId: patientRef(),
    type: t.enum('type', ['ci', 'birth_certificate', 'passport', 'ti', 'cc', 'other']).notNull(),
    country: t.text('country', { length: 2 }).notNull(),
    value: t.text('value', { length: 64 }).notNull(),
    ...timestamps(),
  },
  (cols) => [t.index('patient_identifiers_patient_idx').on(cols.patientId)],
);

/** FHIR RelatedPerson; relationship is an HL7 v3 RoleCode (catalog `relationship`). */
export const patientContacts = t.table(
  'patient_contacts',
  {
    id: t.id(),
    organizationId: orgRef(),
    patientId: patientRef(),
    relationshipCode: t.text('relationship_code', { length: 16 }).notNull(),
    name: t.text('name', { length: 200 }).notNull(),
    phone: t.text('phone', { length: 40 }),
    whatsapp: t.boolean('whatsapp').notNull().default(false),
    email: t.text('email', { length: 320 }),
    isLegalGuardian: t.boolean('is_legal_guardian').notNull().default(false),
    isEmergency: t.boolean('is_emergency').notNull().default(false),
    livesWithPatient: t.boolean('lives_with_patient').notNull().default(false),
    sameAddress: t.boolean('same_address').notNull().default(false),
    whatsappOptedOutAt: t.timestamp('whatsapp_opted_out_at'),
    sort: t.integer('sort').notNull().default(0),
    ...timestamps(),
  },
  (cols) => [
    t.index('patient_contacts_patient_idx').on(cols.patientId, cols.sort),
    t.index('patient_contacts_phone_idx').on(cols.phone),
  ],
);

/** FHIR Condition; status pending → verificationStatus provisional, active/resolved → clinicalStatus. */
export const patientConditions = t.table(
  'patient_conditions',
  {
    id: t.id(),
    organizationId: orgRef(),
    patientId: patientRef(),
    icd10Code: t.text('icd10_code', { length: 8 }).notNull(),
    side: t.enum('side', ['left', 'right', 'bilateral']),
    status: t.enum('status', ['pending', 'active', 'resolved']).notNull(),
    isCleftDiagnosis: t.boolean('is_cleft_diagnosis').notNull().default(false),
    onsetDate: t.text('onset_date', { length: 10 }),
    ...translatable('notes', 'notes'),
    ...timestamps(),
  },
  (cols) => [t.index('patient_conditions_patient_idx').on(cols.patientId)],
);

/** FHIR AllergyIntolerance. */
export const patientAllergies = t.table(
  'patient_allergies',
  {
    id: t.id(),
    organizationId: orgRef(),
    patientId: patientRef(),
    substance: t.text('substance', { length: 200 }).notNull(),
    reaction: t.text('reaction', { length: 300 }),
    severity: t.enum('severity', ['mild', 'moderate', 'severe']),
    status: t.enum('status', ['active', 'inactive', 'resolved']).notNull(),
    ...timestamps(),
  },
  (cols) => [t.index('patient_allergies_patient_idx').on(cols.patientId)],
);

/** History of candidacy changes; the current value is denormalized on `patients`. */
export const candidacyEvents = t.table(
  'candidacy_events',
  {
    id: t.id(),
    organizationId: orgRef(),
    patientId: patientRef(),
    status: t.enum('status', CANDIDACY_STATUSES).notNull(),
    holdReasonCode: t.text('hold_reason_code', { length: 64 }),
    notes: t.text('notes'),
    roundId: t.uuidRef('round_id'),
    changedBy: t.uuidRef('changed_by').references(() => users.id, { onDelete: 'set null' }),
    changedAt: t.timestamp('changed_at').notNull().defaultNow(),
  },
  (cols) => [t.index('candidacy_events_patient_idx').on(cols.patientId, cols.changedAt)],
);

/** Health posts, centers, public or private doctors outside the program (product SPEC §7). */
export const externalProviders = t.table(
  'external_providers',
  {
    id: t.id(),
    organizationId: orgRef(),
    name: t.text('name', { length: 200 }).notNull(),
    kind: t
      .enum('kind', ['health_post', 'health_center', 'public_doctor', 'private_doctor'])
      .notNull(),
    place: t.text('place', { length: 200 }),
    phone: t.text('phone', { length: 40 }),
    ...timestamps(),
  },
  (cols) => [t.index('external_providers_org_idx').on(cols.organizationId, cols.name)],
);

/** Every active patient always has one open next step (product SPEC §7). */
export const nextSteps = t.table(
  'next_steps',
  {
    id: t.id(),
    organizationId: orgRef(),
    patientId: patientRef(),
    what: t.text('what', { length: 300 }).notNull(),
    specialtyCode: t.text('specialty_code', { length: 64 }).notNull(),
    assigneeType: t.enum('assignee_type', ['user', 'external', 'unassigned']).notNull(),
    assigneeUserId: t
      .uuidRef('assignee_user_id')
      .references(() => users.id, { onDelete: 'set null' }),
    externalProviderId: t
      .uuidRef('external_provider_id')
      .references(() => externalProviders.id, { onDelete: 'set null' }),
    /** `YYYY-MM-DD`; past it with status `open` the step is overdue. */
    dueDate: t.text('due_date', { length: 10 }),
    status: t.enum('status', ['open', 'done', 'cancelled']).notNull(),
    createdFrom: t.enum('created_from', ['hold', 'protocol', 'discharge', 'manual']).notNull(),
    doneAt: t.timestamp('done_at'),
    doneBy: t.uuidRef('done_by').references(() => users.id, { onDelete: 'set null' }),
    doneNote: t.text('done_note'),
    createdBy: t.uuidRef('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (cols) => [
    t.index('next_steps_patient_idx').on(cols.patientId, cols.status),
    t.index('next_steps_org_due_idx').on(cols.organizationId, cols.status, cols.dueDate),
  ],
);

/** Clinical notes per specialty (FHIR Composition); the body is translatable (spec §15.4). */
export const clinicalNotes = t.table(
  'clinical_notes',
  {
    id: t.id(),
    organizationId: orgRef(),
    patientId: patientRef(),
    specialtyCode: t.text('specialty_code', { length: 64 }).notNull(),
    authorId: t.uuidRef('author_id').references(() => users.id, { onDelete: 'set null' }),
    noteType: t.enum('note_type', ['evaluation', 'progress', 'procedure', 'other']).notNull(),
    title: t.text('title', { length: 200 }),
    ...translatable('body', 'body'),
    /** `YYYY-MM-DD`. */
    encounterDate: t.text('encounter_date', { length: 10 }).notNull(),
    roundId: t.uuidRef('round_id'),
    /**
     * Only on `specialty_code = 'other'` (a consult of a specialty without its own chart tab,
     * e.g. a screening station): who saw the patient and in which specialty, as typed.
     */
    specialistName: t.text('specialist_name', { length: 200 }),
    specialtyLabel: t.text('specialty_label', { length: 200 }),
    ...timestamps(),
  },
  (cols) => [
    t.index('clinical_notes_patient_idx').on(cols.patientId, cols.encounterDate),
    t.index('clinical_notes_org_idx').on(cols.organizationId, cols.updatedAt),
  ],
);

/** Vital signs and simple measurements (FHIR Observation, LOINC codes). */
export const observations = t.table(
  'observations',
  {
    id: t.id(),
    organizationId: orgRef(),
    patientId: patientRef(),
    /** LOINC: 29463-7 weight, 8302-2 height, 8310-5 temperature, 882-1 blood type, … */
    code: t.text('code', { length: 16 }).notNull(),
    value: t.text('value', { length: 64 }).notNull(),
    unit: t.text('unit', { length: 16 }),
    specialtyCode: t.text('specialty_code', { length: 64 }).notNull(),
    effectiveAt: t.timestamp('effective_at').notNull(),
    roundId: t.uuidRef('round_id'),
    recordedBy: t.uuidRef('recorded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [t.index('observations_patient_idx').on(cols.patientId, cols.code, cols.effectiveAt)],
);

/** What the program prescribed (FHIR MedicationRequest); no dispensing control. */
export const prescriptions = t.table(
  'prescriptions',
  {
    id: t.id(),
    organizationId: orgRef(),
    patientId: patientRef(),
    specialtyCode: t.text('specialty_code', { length: 64 }).notNull(),
    prescriberId: t.uuidRef('prescriber_id').references(() => users.id, { onDelete: 'set null' }),
    medication: t.text('medication', { length: 200 }).notNull(),
    dose: t.text('dose', { length: 200 }).notNull(),
    duration: t.text('duration', { length: 100 }),
    status: t.enum('status', ['active', 'ended']).notNull(),
    /** `YYYY-MM-DD`. */
    prescribedOn: t.text('prescribed_on', { length: 10 }).notNull(),
    notes: t.text('notes'),
    ...timestamps(),
  },
  (cols) => [t.index('prescriptions_patient_idx').on(cols.patientId, cols.status)],
);

/** Studies (FHIR DocumentReference): an uploaded file, a web link, or only a physical record. */
export const studies = t.table(
  'studies',
  {
    id: t.id(),
    organizationId: orgRef(),
    patientId: patientRef(),
    kind: t.enum('kind', ['file', 'link', 'physical']).notNull(),
    fileId: t.uuidRef('file_id').references(() => files.id, { onDelete: 'set null' }),
    url: t.text('url', { length: 2048 }),
    physicalLocation: t.text('physical_location', { length: 300 }),
    studyType: t.text('study_type', { length: 120 }).notNull(),
    specialtyCode: t.text('specialty_code', { length: 64 }).notNull(),
    /** `YYYY-MM-DD`. */
    studyDate: t.text('study_date', { length: 10 }).notNull(),
    notes: t.text('notes'),
    createdBy: t.uuidRef('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (cols) => [t.index('studies_patient_idx').on(cols.patientId, cols.studyDate)],
);

/** Clinical photos and videos (FHIR Media), grouped by session; standard views are suggested. */
export const patientMedia = t.table(
  'patient_media',
  {
    id: t.id(),
    organizationId: orgRef(),
    patientId: patientRef(),
    fileId: t
      .uuidRef('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    kind: t.enum('kind', ['photo', 'video']).notNull(),
    viewCode: t.text('view_code', { length: 64 }),
    session: t
      .enum('session', ['registration', 'screening', 'pre_op', 'post_op', 'feeding', 'speech'])
      .notNull(),
    roundId: t.uuidRef('round_id'),
    takenAt: t.timestamp('taken_at').notNull(),
    createdBy: t.uuidRef('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [t.index('patient_media_patient_idx').on(cols.patientId, cols.takenAt)],
);

/** Photos of signed consents (FHIR Consent); suggested, never required. */
export const consents = t.table(
  'consents',
  {
    id: t.id(),
    organizationId: orgRef(),
    patientId: patientRef(),
    type: t.enum('type', ['surgery', 'photo_data_use']).notNull(),
    fileId: t.uuidRef('file_id').references(() => files.id, { onDelete: 'set null' }),
    signedByContactId: t
      .uuidRef('signed_by_contact_id')
      .references(() => patientContacts.id, { onDelete: 'set null' }),
    signedAt: t.timestamp('signed_at').notNull(),
    roundId: t.uuidRef('round_id'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [t.index('consents_patient_idx').on(cols.patientId)],
);

/** Saved smart-list filters; `owner_user_id = null` means shared with the organization. */
export const savedLists = t.table(
  'saved_lists',
  {
    id: t.id(),
    organizationId: orgRef(),
    ownerUserId: t.uuidRef('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
    name: t.text('name', { length: 120 }).notNull(),
    filter: t.json('filter').$type<Record<string, unknown>>().notNull(),
    sort: t.integer('sort').notNull().default(0),
    ...timestamps(),
  },
  (cols) => [t.index('saved_lists_org_idx').on(cols.organizationId, cols.ownerUserId)],
);
