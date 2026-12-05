/**
 * Surgery rounds, screening and OR planning (plan/16, product DATA-MODEL §6). A round is a
 * partner mission or a local round; candidacy lives on the patient, not here.
 */
import { organizations } from './emr-orgs.js';
import type { LocalizedLabels } from './emr-orgs.js';
import { patients } from './emr-patients.js';
import { files } from './files.js';
import { users } from './users.js';
import { t } from '../../dsl/index.js';

const roundRef = () =>
  t
    .uuidRef('round_id')
    .notNull()
    .references(() => surgeryRounds.id, { onDelete: 'cascade' });

const patientRef = () =>
  t
    .uuidRef('patient_id')
    .notNull()
    .references(() => patients.id, { onDelete: 'cascade' });

export const surgeryRounds = t.table(
  'surgery_rounds',
  {
    id: t.id(),
    organizationId: t
      .uuidRef('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict' }),
    partnerOrgId: t
      .uuidRef('partner_org_id')
      .references(() => organizations.id, { onDelete: 'set null' }),
    type: t.enum('type', ['mission', 'local']).notNull(),
    name: t.text('name', { length: 200 }).notNull(),
    hospital: t.text('hospital', { length: 200 }).notNull(),
    cityMunicipalityCode: t.text('city_municipality_code', { length: 64 }),
    /** `YYYY-MM-DD` dates. Surgery dates are null for a local round without surgery (check-ups, data collection). */
    screeningDate: t.text('screening_date', { length: 10 }),
    surgeryStartDate: t.text('surgery_start_date', { length: 10 }),
    surgeryEndDate: t.text('surgery_end_date', { length: 10 }),
    tablesCount: t.integer('tables_count').notNull(),
    /** `HH:MM`, local time of the round. */
    firstCaseTime: t.text('first_case_time', { length: 5 }).notNull(),
    closeTime: t.text('close_time', { length: 5 }).notNull(),
    turnoverMinutes: t.integer('turnover_minutes').notNull(),
    status: t.enum('status', ['planning', 'active', 'closed']).notNull(),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [t.index('surgery_rounds_org_idx').on(cols.organizationId, cols.surgeryStartDate)],
);

/** Standard minutes per procedure for this round (overrides the catalog default). */
export const roundProcedureDurations = t.table(
  'round_procedure_durations',
  {
    roundId: roundRef(),
    procedureCode: t.text('procedure_code', { length: 64 }).notNull(),
    minutes: t.integer('minutes').notNull(),
  },
  (cols) => [t.primaryKey({ columns: [cols.roundId, cols.procedureCode] })],
);

/** The screening circuit of a round, copied from the defaults and then edited. */
export const roundStations = t.table(
  'round_stations',
  {
    id: t.id(),
    roundId: roundRef(),
    code: t.text('code', { length: 64 }).notNull(),
    labels: t.json('labels').$type<LocalizedLabels>().notNull(),
    kind: t.enum('kind', ['required', 'optional']).notNull(),
    active: t.boolean('active').notNull().default(true),
    sort: t.integer('sort').notNull(),
    isCustom: t.boolean('is_custom').notNull().default(false),
    /**
     * Chart section the station opens in the Screening section: `general`, `vitals`, `media`,
     * `other` (other specialties) or a specialty code. Null = derived from the code
     * (`defaultChartSection`), so rows created before the column existed need no backfill.
     */
    chartSection: t.text('chart_section', { length: 64 }),
  },
  (cols) => [t.unique('round_stations_uq').on(cols.roundId, cols.code)],
);

export const roundCandidates = t.table(
  'round_candidates',
  {
    roundId: roundRef(),
    patientId: patientRef(),
    source: t.enum('source', ['preloaded', 'walk_in']).notNull(),
    addedAt: t.timestamp('added_at').notNull().defaultNow(),
  },
  (cols) => [
    t.primaryKey({ columns: [cols.roundId, cols.patientId] }),
    t.index('round_candidates_patient_idx').on(cols.patientId),
  ],
);

export const screeningVisits = t.table(
  'screening_visits',
  {
    id: t.id(),
    roundId: roundRef(),
    patientId: patientRef(),
    currentStationCode: t.text('current_station_code', { length: 64 }),
    result: t.enum('result', ['approved', 'on_hold']),
    arrivedAt: t.timestamp('arrived_at').notNull().defaultNow(),
    finishedAt: t.timestamp('finished_at'),
    /**
     * Code of the pre-printed QR card handed to the patient for this round (case-sensitive). The
     * same physical card is reused in later rounds, so it is unique per round, not globally.
     */
    cardCode: t.text('card_code', { length: 64 }),
  },
  (cols) => [
    t.unique('screening_visits_uq').on(cols.roundId, cols.patientId),
    t.unique('screening_visits_card_uq').on(cols.roundId, cols.cardCode),
  ],
);

export const screeningStationEvents = t.table(
  'screening_station_events',
  {
    id: t.id(),
    visitId: t
      .uuidRef('visit_id')
      .notNull()
      .references(() => screeningVisits.id, { onDelete: 'cascade' }),
    stationCode: t.text('station_code', { length: 64 }).notNull(),
    userId: t.uuidRef('user_id').references(() => users.id, { onDelete: 'set null' }),
    startedAt: t.timestamp('started_at').notNull().defaultNow(),
    finishedAt: t.timestamp('finished_at'),
    notes: t.text('notes'),
  },
  (cols) => [t.index('screening_station_events_visit_idx').on(cols.visitId, cols.startedAt)],
);

/** One case on the OR board; `planned_start` is recomputed by the API on every move. */
export const surgeryCases = t.table(
  'surgery_cases',
  {
    id: t.id(),
    roundId: roundRef(),
    patientId: patientRef(),
    /** `YYYY-MM-DD`, null while the case waits in "Ready, not scheduled". */
    caseDate: t.text('case_date', { length: 10 }),
    tableNo: t.integer('table_no'),
    sort: t.integer('sort').notNull().default(0),
    /** `HH:MM`. */
    plannedStart: t.text('planned_start', { length: 5 }),
    durationMinutes: t.integer('duration_minutes').notNull(),
    durationAdjusted: t.boolean('duration_adjusted').notNull().default(false),
    adjustReason: t.text('adjust_reason', { length: 300 }),
    status: t.enum('status', ['planned', 'not_operated', 'done']).notNull(),
    notOperatedReason: t.text('not_operated_reason', { length: 64 }),
    clearedAt: t.timestamp('cleared_at'),
    clearedBy: t.uuidRef('cleared_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [
    t.index('surgery_cases_board_idx').on(cols.roundId, cols.caseDate, cols.tableNo, cols.sort),
    t.index('surgery_cases_patient_idx').on(cols.patientId),
  ],
);

export const surgeryCaseProcedures = t.table(
  'surgery_case_procedures',
  {
    caseId: t
      .uuidRef('case_id')
      .notNull()
      .references(() => surgeryCases.id, { onDelete: 'cascade' }),
    procedureCode: t.text('procedure_code', { length: 64 }).notNull(),
    minutes: t.integer('minutes').notNull(),
  },
  (cols) => [t.primaryKey({ columns: [cols.caseId, cols.procedureCode] })],
);

/** Mission documents (agreements, team list, forms, training videos…). */
export const roundDocuments = t.table(
  'round_documents',
  {
    id: t.id(),
    roundId: roundRef(),
    fileId: t
      .uuidRef('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    kind: t.enum('kind', ['pdf', 'image', 'video', 'other']).notNull(),
    categoryCode: t.text('category_code', { length: 64 }).notNull(),
    title: t.text('title', { length: 200 }).notNull(),
    uploadedBy: t.uuidRef('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [t.index('round_documents_round_idx').on(cols.roundId, cols.createdAt)],
);
