/**
 * Post-op, follow-up rules, group review days and treatment protocols (plan/17, product
 * DATA-MODEL §4 and §7). Discharge is `surgery_cases.cleared_at`/`cleared_by`.
 */
import { organizations, type LocalizedLabels } from './emr-orgs.js';
import { patients } from './emr-patients.js';
import { surgeryCases } from './emr-rounds.js';
import { users } from './users.js';
import { t } from '../../dsl/index.js';
import { translatable } from '../../translatable.js';

const caseRef = () =>
  t
    .uuidRef('case_id')
    .notNull()
    .references(() => surgeryCases.id, { onDelete: 'cascade' });

export const operativeNotes = t.table(
  'operative_notes',
  {
    id: t.id(),
    caseId: caseRef(),
    surgeonId: t.uuidRef('surgeon_id').references(() => users.id, { onDelete: 'set null' }),
    procedurePerformed: t.text('procedure_performed', { length: 300 }).notNull(),
    ...translatable('findings', 'findings'),
    complications: t.text('complications'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [t.unique('operative_notes_case_uq').on(cols.caseId)],
);

export const pacuNotes = t.table(
  'pacu_notes',
  {
    id: t.id(),
    caseId: caseRef(),
    authorId: t.uuidRef('author_id').references(() => users.id, { onDelete: 'set null' }),
    ...translatable('body', 'body'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [t.index('pacu_notes_case_idx').on(cols.caseId, cols.createdAt)],
);

/** Follow-up next steps created when a case is cleared for discharge. */
export const followupRules = t.table(
  'followup_rules',
  {
    id: t.id(),
    organizationId: t
      .uuidRef('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    /** `null` applies to every procedure. */
    procedureCode: t.text('procedure_code', { length: 64 }),
    offsetDays: t.integer('offset_days').notNull(),
    labels: t.json('labels').$type<LocalizedLabels>().notNull(),
    specialtyCode: t.text('specialty_code', { length: 64 }).notNull(),
    active: t.boolean('active').notNull().default(true),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [t.index('followup_rules_org_idx').on(cols.organizationId)],
);

export const reviewDays = t.table(
  'review_days',
  {
    id: t.id(),
    organizationId: t
      .uuidRef('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    /** `YYYY-MM-DD`. */
    date: t.text('date', { length: 10 }).notNull(),
    time: t.text('time', { length: 5 }),
    place: t.text('place', { length: 200 }).notNull(),
    doctorUserId: t.uuidRef('doctor_user_id').references(() => users.id, { onDelete: 'set null' }),
    notes: t.text('notes'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [t.index('review_days_org_idx').on(cols.organizationId, cols.date)],
);

export const reviewDayPatients = t.table(
  'review_day_patients',
  {
    reviewDayId: t
      .uuidRef('review_day_id')
      .notNull()
      .references(() => reviewDays.id, { onDelete: 'cascade' }),
    patientId: t
      .uuidRef('patient_id')
      .notNull()
      .references(() => patients.id, { onDelete: 'cascade' }),
    notifiedAt: t.timestamp('notified_at'),
  },
  (cols) => [t.primaryKey({ columns: [cols.reviewDayId, cols.patientId] })],
);

/** ACPA-based protocol steps; `organization_id = null` is the default every org starts from. */
export const protocolSteps = t.table(
  'protocol_steps',
  {
    id: t.id(),
    organizationId: t
      .uuidRef('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' }),
    /** ICD-10 prefix the step applies to (`Q35`, `Q36`, `Q37`) or `any`. */
    cleftType: t.text('cleft_type', { length: 16 }).notNull(),
    stepCode: t.text('step_code', { length: 64 }).notNull(),
    labels: t.json('labels').$type<LocalizedLabels>().notNull(),
    specialtyCode: t.text('specialty_code', { length: 64 }).notNull(),
    ageFromMonths: t.integer('age_from_months').notNull(),
    ageToMonths: t.integer('age_to_months').notNull(),
    procedureCode: t.text('procedure_code', { length: 64 }),
    sort: t.integer('sort').notNull().default(0),
    active: t.boolean('active').notNull().default(true),
  },
  (cols) => [t.index('protocol_steps_org_idx').on(cols.organizationId, cols.sort)],
);
