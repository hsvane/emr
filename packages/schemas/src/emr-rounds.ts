/**
 * Surgery rounds, screening, planning, post-op and WhatsApp DTOs (plan/16–18).
 */
import { type Static, type TLiteral, type TSchema, type TUnion, Type } from '@sinclair/typebox';

import { Id, NullableId, NullableString, NullableTimestamp, Timestamp } from './common.js';
import { CARD_CODE_PATTERN } from './emr-logic.js';
import {
  ClockTime,
  Code,
  IsoDate,
  LocalizedLabels,
  NextStepBody,
  type PatientSummary,
} from './emr.js';

const Enum = <const T extends readonly string[]>(values: T) =>
  Type.Union(values.map((value) => Type.Literal(value))) as TUnion<TLiteral<T[number]>[]>;
const Nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);
const SummaryRef = Type.Unsafe<PatientSummary>({ $ref: 'PatientSummary#' });

// --- rounds ---------------------------------------------------------------------------------

export const ROUND_TYPES = ['mission', 'local'] as const;
export const ROUND_STATUSES = ['planning', 'active', 'closed'] as const;

export const RoundStation = Type.Object({
  id: Id,
  code: Type.String(),
  labels: LocalizedLabels,
  kind: Enum(['required', 'optional'] as const),
  active: Type.Boolean(),
  sort: Type.Integer(),
  isCustom: Type.Boolean(),
  /** Chart section opened in the Screening section (explicit, or derived from the code). */
  chartSection: Type.String(),
  /** False when `chartSection` is derived (no explicit choice saved). */
  chartSectionSet: Type.Boolean(),
});
export type RoundStation = Static<typeof RoundStation>;

export const Round = Type.Object(
  {
    id: Id,
    organizationId: Id,
    partnerOrgId: NullableId,
    type: Enum(ROUND_TYPES),
    name: Type.String(),
    hospital: Type.String(),
    cityMunicipalityCode: NullableString,
    screeningDate: Nullable(IsoDate),
    surgeryStartDate: Nullable(IsoDate),
    surgeryEndDate: Nullable(IsoDate),
    tablesCount: Type.Integer(),
    firstCaseTime: ClockTime,
    closeTime: ClockTime,
    turnoverMinutes: Type.Integer(),
    status: Enum(ROUND_STATUSES),
    candidateCount: Type.Integer(),
    durations: Type.Record(Type.String(), Type.Integer()),
    stations: Type.Array(RoundStation),
  },
  { $id: 'Round' },
);
export type Round = Static<typeof Round>;

const RoundFields = {
  partnerOrgId: Type.Optional(Nullable(Id)),
  type: Enum(ROUND_TYPES),
  name: Type.String({ minLength: 1, maxLength: 200 }),
  hospital: Type.String({ minLength: 1, maxLength: 200 }),
  cityMunicipalityCode: Type.Optional(Nullable(Code)),
  screeningDate: Type.Optional(Nullable(IsoDate)),
  surgeryStartDate: Type.Optional(Nullable(IsoDate)),
  surgeryEndDate: Type.Optional(Nullable(IsoDate)),
  tablesCount: Type.Optional(Type.Integer({ minimum: 1, maximum: 12 })),
  firstCaseTime: Type.Optional(ClockTime),
  closeTime: Type.Optional(ClockTime),
  turnoverMinutes: Type.Optional(Type.Integer({ minimum: 0, maximum: 120 })),
  status: Type.Optional(Enum(ROUND_STATUSES)),
};
export const CreateRoundBody = Type.Object(
  { organizationId: Id, ...RoundFields },
  { additionalProperties: false },
);
export type CreateRoundBody = Static<typeof CreateRoundBody>;
export const UpdateRoundBody = Type.Partial(Type.Object(RoundFields), {
  additionalProperties: false,
});
export type UpdateRoundBody = Static<typeof UpdateRoundBody>;

export const DurationsBody = Type.Object(
  {
    durations: Type.Record(
      Type.String({ maxLength: 64 }),
      Type.Integer({ minimum: 0, maximum: 720 }),
    ),
  },
  { additionalProperties: false },
);
export type DurationsBody = Static<typeof DurationsBody>;

export const StationsBody = Type.Object(
  {
    stations: Type.Array(
      Type.Object(
        {
          code: Code,
          labels: LocalizedLabels,
          kind: Enum(['required', 'optional'] as const),
          active: Type.Boolean(),
          /** `general`, `vitals`, `media`, `other` or a specialty code; null derives it. */
          chartSection: Type.Optional(Nullable(Code)),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: 30 },
    ),
  },
  { additionalProperties: false },
);
export type StationsBody = Static<typeof StationsBody>;

export const CandidatesBody = Type.Object(
  { patientIds: Type.Array(Id, { minItems: 1, maxItems: 500 }) },
  { additionalProperties: false },
);
export type CandidatesBody = Static<typeof CandidatesBody>;

export const RoundCandidate = Type.Object({
  patient: SummaryRef,
  source: Enum(['preloaded', 'walk_in'] as const),
  addedAt: Timestamp,
});

// --- screening ------------------------------------------------------------------------------

export const ScreeningCard = Type.Object({
  visitId: NullableId,
  patient: SummaryRef,
  stationCode: NullableString,
  result: Nullable(Enum(['approved', 'on_hold'] as const)),
  source: Enum(['preloaded', 'walk_in'] as const),
  arrivedAt: NullableTimestamp,
  visitedStations: Type.Array(Type.String()),
  /** Stations whose data was saved (their station event is finished). */
  coveredStations: Type.Array(Type.String()),
  /** QR card linked for this round, if any. */
  cardCode: NullableString,
});
export type ScreeningCard = Static<typeof ScreeningCard>;

export const ScreeningBoard = Type.Object({
  round: Type.Unsafe<Round>({ $ref: 'Round#' }),
  /** Candidates not arrived yet. */
  notArrived: Type.Array(ScreeningCard),
  /** `stationCode → cards`, in station order. */
  columns: Type.Array(
    Type.Object({ stationCode: Type.String(), cards: Type.Array(ScreeningCard) }),
  ),
  done: Type.Array(ScreeningCard),
});
export type ScreeningBoard = Static<typeof ScreeningBoard>;

export const AdvanceBody = Type.Object(
  {
    /** Next station; omitted with a `result` to finish the visit. */
    toStation: Type.Optional(Code),
    result: Type.Optional(Enum(['approved', 'on_hold'] as const)),
    holdReasonCode: Type.Optional(Code),
    nextStep: Type.Optional(NextStepBody),
    notes: Type.Optional(Type.String({ maxLength: 2000 })),
  },
  { additionalProperties: false },
);
export type AdvanceBody = Static<typeof AdvanceBody>;

/** A preloaded candidate arriving, or a walk-in (added as a candidate on the spot). */
export const CardCode = Type.String({ minLength: 4, maxLength: 64, pattern: CARD_CODE_PATTERN });
export const ArriveBody = Type.Object(
  {
    patientId: Id,
    /** QR card to link for this round (Screening section); free in this round, else 409. */
    cardCode: Type.Optional(CardCode),
  },
  { additionalProperties: false },
);
export type ArriveBody = Static<typeof ArriveBody>;

/** Link, replace or (null) remove the QR card of a visit. */
export const CardBody = Type.Object(
  { cardCode: Nullable(CardCode) },
  { additionalProperties: false },
);
export type CardBody = Static<typeof CardBody>;

/** Saving a station's data in the Screening section covers it and moves to the next one. */
export const CoverBody = Type.Object({ stationCode: Code }, { additionalProperties: false });
export type CoverBody = Static<typeof CoverBody>;

/** The Supervisor marks a station of a patient as covered or pending, without moving them. */
export const StationStateBody = Type.Object(
  { stationCode: Code, covered: Type.Boolean() },
  { additionalProperties: false },
);
export type StationStateBody = Static<typeof StationStateBody>;

export const CardLookupParams = Type.Object({ id: Id, code: CardCode });

/** One patient of the Screening section (a scanned card, or a row of the dashboard). */
export const ScreeningEntry = Type.Object({
  round: Type.Unsafe<Round>({ $ref: 'Round#' }),
  card: ScreeningCard,
});
export type ScreeningEntry = Static<typeof ScreeningEntry>;

export const RoundListQuery = Type.Object({
  organizationId: Type.Optional(Id),
  status: Type.Optional(Enum(ROUND_STATUSES)),
});
export type RoundListQuery = Static<typeof RoundListQuery>;

export const PlanningQuery = Type.Object({ date: Type.Optional(IsoDate) });
/** `date` defaults to the first surgery day of the round. */
export const DailyPlanQuery = Type.Object({ date: Type.Optional(IsoDate) });

// --- planning -------------------------------------------------------------------------------

export const SurgeryCase = Type.Object(
  {
    id: Id,
    patient: SummaryRef,
    caseDate: Nullable(IsoDate),
    tableNo: Nullable(Type.Integer()),
    sort: Type.Integer(),
    plannedStart: Nullable(ClockTime),
    plannedEnd: Nullable(ClockTime),
    overrun: Type.Boolean(),
    durationMinutes: Type.Integer(),
    durationAdjusted: Type.Boolean(),
    adjustReason: NullableString,
    procedures: Type.Array(Type.Object({ code: Type.String(), minutes: Type.Integer() })),
    status: Enum(['planned', 'not_operated', 'done'] as const),
    notOperatedReason: NullableString,
    clearedAt: NullableTimestamp,
  },
  { $id: 'SurgeryCase' },
);
export type SurgeryCase = Static<typeof SurgeryCase>;

export const PlanningBoard = Type.Object({
  round: Type.Unsafe<Round>({ $ref: 'Round#' }),
  days: Type.Array(IsoDate),
  /** Ready patients without a case on the board; out of town first. */
  ready: Type.Array(SummaryRef),
  cases: Type.Array(Type.Unsafe<SurgeryCase>({ $ref: 'SurgeryCase#' })),
});
export type PlanningBoard = Static<typeof PlanningBoard>;

export const MoveCaseBody = Type.Object(
  {
    /** An existing case, or a ready patient to schedule. */
    caseId: Type.Optional(Id),
    patientId: Type.Optional(Id),
    caseDate: IsoDate,
    tableNo: Type.Integer({ minimum: 1, maximum: 12 }),
    index: Type.Integer({ minimum: 0 }),
    /** Procedure codes; required when scheduling a patient (a new case), ignored for a move. */
    procedures: Type.Optional(Type.Array(Code, { minItems: 1, maxItems: 10 })),
  },
  { additionalProperties: false },
);
export type MoveCaseBody = Static<typeof MoveCaseBody>;

export const UpdateCaseBody = Type.Object(
  {
    procedures: Type.Optional(
      Type.Array(
        Type.Object({
          code: Code,
          minutes: Type.Optional(Type.Integer({ minimum: 0, maximum: 720 })),
        }),
        {
          minItems: 1,
          maxItems: 10,
        },
      ),
    ),
    adjustMinutes: Type.Optional(Type.Integer({ minimum: -240, maximum: 240, multipleOf: 15 })),
    adjustReason: Type.Optional(Nullable(Type.String({ maxLength: 300 }))),
    status: Type.Optional(Enum(['planned', 'not_operated', 'done'] as const)),
    notOperatedReason: Type.Optional(Code),
  },
  { additionalProperties: false },
);
export type UpdateCaseBody = Static<typeof UpdateCaseBody>;

export const DailyPlan = Type.Object({
  round: Type.Unsafe<Round>({ $ref: 'Round#' }),
  /** Null for a local round without surgery days: there is no plan to print. */
  date: Nullable(IsoDate),
  tables: Type.Array(
    Type.Object({
      tableNo: Type.Integer(),
      cases: Type.Array(
        Type.Object({
          caseId: Id,
          start: ClockTime,
          end: ClockTime,
          patient: SummaryRef,
          procedures: Type.Array(Type.String()),
          alerts: Type.Array(Type.String()),
          weight: NullableString,
          guardianPhone: NullableString,
        }),
      ),
    }),
  ),
});
export type DailyPlan = Static<typeof DailyPlan>;

export const RoundDocument = Type.Object({
  id: Id,
  fileId: Id,
  url: NullableString,
  mime: Type.String(),
  size: Type.Integer(),
  kind: Enum(['pdf', 'image', 'video', 'other'] as const),
  categoryCode: Type.String(),
  title: Type.String(),
  uploadedBy: NullableId,
  uploadedByName: NullableString,
  createdAt: Timestamp,
});
export type RoundDocument = Static<typeof RoundDocument>;
export const RoundDocumentBody = Type.Object(
  {
    fileId: Id,
    categoryCode: Code,
    title: Type.String({ minLength: 1, maxLength: 200 }),
  },
  { additionalProperties: false },
);
export type RoundDocumentBody = Static<typeof RoundDocumentBody>;

// --- post-op (plan/17) ----------------------------------------------------------------------

export const OperativeNoteBody = Type.Object(
  {
    procedurePerformed: Type.String({ minLength: 1, maxLength: 300 }),
    findings: Type.Optional(Nullable(Type.String({ maxLength: 8000 }))),
    complications: Type.Optional(Nullable(Type.String({ maxLength: 4000 }))),
  },
  { additionalProperties: false },
);
export type OperativeNoteBody = Static<typeof OperativeNoteBody>;
export const PacuNoteBody = Type.Object(
  { body: Type.String({ minLength: 1, maxLength: 8000 }) },
  { additionalProperties: false },
);
export type PacuNoteBody = Static<typeof PacuNoteBody>;

export const PostopCase = Type.Object({
  case: Type.Unsafe<SurgeryCase>({ $ref: 'SurgeryCase#' }),
  operativeNote: Nullable(
    Type.Object({
      id: Id,
      surgeonName: NullableString,
      procedurePerformed: Type.String(),
      findings: NullableString,
      complications: NullableString,
      createdAt: Timestamp,
    }),
  ),
  pacuNotes: Type.Array(
    Type.Object({ id: Id, authorName: NullableString, body: Type.String(), createdAt: Timestamp }),
  ),
  clearedByName: NullableString,
});
export type PostopCase = Static<typeof PostopCase>;

export const ReviewDay = Type.Object({
  id: Id,
  organizationId: Id,
  date: IsoDate,
  time: Nullable(ClockTime),
  place: Type.String(),
  doctorUserId: NullableId,
  doctorName: NullableString,
  notes: NullableString,
  patients: Type.Array(SummaryRef),
});
export type ReviewDay = Static<typeof ReviewDay>;
export const ReviewDayBody = Type.Object(
  {
    organizationId: Id,
    date: IsoDate,
    time: Type.Optional(Nullable(ClockTime)),
    place: Type.String({ minLength: 1, maxLength: 200 }),
    doctorUserId: Type.Optional(Nullable(Id)),
    notes: Type.Optional(Nullable(Type.String({ maxLength: 2000 }))),
    patientIds: Type.Optional(Type.Array(Id, { maxItems: 200 })),
  },
  { additionalProperties: false },
);
export type ReviewDayBody = Static<typeof ReviewDayBody>;
export const UpdateReviewDayBody = Type.Partial(
  Type.Omit(ReviewDayBody, ['organizationId', 'patientIds']),
  {
    additionalProperties: false,
  },
);
export type UpdateReviewDayBody = Static<typeof UpdateReviewDayBody>;
export const ReviewDayPatientsBody = Type.Object(
  { patientIds: Type.Array(Id, { maxItems: 200 }) },
  { additionalProperties: false },
);
export type ReviewDayPatientsBody = Static<typeof ReviewDayPatientsBody>;
export const ReviewDayQuery = Type.Object({
  organizationId: Type.Optional(Id),
  from: Type.Optional(IsoDate),
});
export type ReviewDayQuery = Static<typeof ReviewDayQuery>;
/** Organization-level configuration (follow-up rules, protocols); defaults to the global rows. */
export const OrgConfigQuery = Type.Object({ organizationId: Type.Optional(Id) });

export const FollowupRule = Type.Object({
  id: Id,
  organizationId: Id,
  procedureCode: NullableString,
  offsetDays: Type.Integer(),
  labels: LocalizedLabels,
  specialtyCode: Type.String(),
  active: Type.Boolean(),
});
export type FollowupRule = Static<typeof FollowupRule>;
export const FollowupRulesBody = Type.Object(
  {
    organizationId: Id,
    rules: Type.Array(
      Type.Object(
        {
          procedureCode: Type.Optional(Nullable(Code)),
          offsetDays: Type.Integer({ minimum: 0, maximum: 3650 }),
          labels: LocalizedLabels,
          specialtyCode: Code,
          active: Type.Optional(Type.Boolean()),
        },
        { additionalProperties: false },
      ),
      { maxItems: 100 },
    ),
  },
  { additionalProperties: false },
);
export type FollowupRulesBody = Static<typeof FollowupRulesBody>;

export const ProtocolStep = Type.Object({
  id: Id,
  organizationId: NullableId,
  cleftType: Type.String(),
  stepCode: Type.String(),
  labels: LocalizedLabels,
  specialtyCode: Type.String(),
  ageFromMonths: Type.Integer(),
  ageToMonths: Type.Integer(),
  procedureCode: NullableString,
  sort: Type.Integer(),
  active: Type.Boolean(),
});
export type ProtocolStep = Static<typeof ProtocolStep>;
export const ProtocolBody = Type.Object(
  {
    organizationId: Id,
    steps: Type.Array(
      Type.Object(
        {
          cleftType: Type.String({ minLength: 1, maxLength: 16 }),
          stepCode: Code,
          labels: LocalizedLabels,
          specialtyCode: Code,
          ageFromMonths: Type.Integer({ minimum: 0, maximum: 600 }),
          ageToMonths: Type.Integer({ minimum: 0, maximum: 600 }),
          procedureCode: Type.Optional(Nullable(Code)),
          active: Type.Optional(Type.Boolean()),
        },
        { additionalProperties: false },
      ),
      { maxItems: 100 },
    ),
  },
  { additionalProperties: false },
);
export type ProtocolBody = Static<typeof ProtocolBody>;

export const PatientProtocol = Type.Object({
  ageMonths: Type.Integer(),
  steps: Type.Array(
    Type.Object({
      step: ProtocolStep,
      state: Enum(['upcoming', 'due', 'overdue', 'future', 'done'] as const),
    }),
  ),
});
export type PatientProtocol = Static<typeof PatientProtocol>;

// --- WhatsApp (plan/18) ---------------------------------------------------------------------

export const WaSender = Type.Object({
  id: Id,
  organizationId: Id,
  phone: Type.String(),
  label: Type.String(),
  status: Enum(['unlinked', 'linking', 'connected', 'disconnected'] as const),
  rateMessages: Type.Integer(),
  rateSeconds: Type.Integer(),
  jitterMinS: Type.Integer(),
  jitterMaxS: Type.Integer(),
  lastSeenAt: NullableTimestamp,
});
export type WaSender = Static<typeof WaSender>;
export const WaSenderBody = Type.Object(
  {
    organizationId: Id,
    phone: Type.String({ minLength: 6, maxLength: 40 }),
    label: Type.String({ minLength: 1, maxLength: 120 }),
    rateMessages: Type.Optional(Type.Integer({ minimum: 1, maximum: 60 })),
    rateSeconds: Type.Optional(Type.Integer({ minimum: 1, maximum: 3600 })),
    jitterMinS: Type.Optional(Type.Integer({ minimum: 0, maximum: 600 })),
    jitterMaxS: Type.Optional(Type.Integer({ minimum: 0, maximum: 600 })),
  },
  { additionalProperties: false },
);
export type WaSenderBody = Static<typeof WaSenderBody>;
export const UpdateWaSenderBody = Type.Partial(Type.Omit(WaSenderBody, ['organizationId']), {
  additionalProperties: false,
});
export type UpdateWaSenderBody = Static<typeof UpdateWaSenderBody>;

export const WaTemplate = Type.Object({
  id: Id,
  organizationId: Id,
  name: Type.String(),
  locale: Type.String(),
  variants: Type.Array(Type.Object({ id: Id, body: Type.String() })),
});
export type WaTemplate = Static<typeof WaTemplate>;
export const WaTemplateBody = Type.Object(
  {
    organizationId: Id,
    name: Type.String({ minLength: 1, maxLength: 120 }),
    locale: Type.String({ minLength: 2, maxLength: 10 }),
    variants: Type.Array(Type.String({ minLength: 1, maxLength: 2000 }), {
      minItems: 1,
      maxItems: 10,
    }),
  },
  { additionalProperties: false },
);
export type WaTemplateBody = Static<typeof WaTemplateBody>;

export const CampaignBody = Type.Object(
  {
    organizationId: Id,
    senderId: Id,
    templateId: Id,
    /** Same filter as `GET /v1/patients` (list, q, specialty, ageGroup, status, roundId). */
    filter: Type.Record(Type.String(), Type.Unknown()),
    values: Type.Object(
      {
        date: Type.Optional(Type.String({ maxLength: 40 })),
        time: Type.Optional(Type.String({ maxLength: 20 })),
        hospital: Type.Optional(Type.String({ maxLength: 200 })),
      },
      { additionalProperties: false },
    ),
    onlyRepliedBefore: Type.Optional(Type.Boolean()),
    /** `guardians` (legal guardians with WhatsApp) or `all_contacts`. */
    audience: Type.Optional(Enum(['guardians', 'all_contacts'] as const)),
  },
  { additionalProperties: false },
);
export type CampaignBody = Static<typeof CampaignBody>;

export const CampaignPreview = Type.Object({
  recipients: Type.Integer(),
  skipped: Type.Record(Type.String(), Type.Integer()),
  samples: Type.Array(Type.Object({ phone: Type.String(), body: Type.String() })),
  estimatedMinutes: Type.Integer(),
});
export type CampaignPreview = Static<typeof CampaignPreview>;

export const Campaign = Type.Object({
  id: Id,
  organizationId: Id,
  senderId: Id,
  templateId: Id,
  status: Enum(['queued', 'sending', 'done', 'cancelled'] as const),
  counts: Type.Record(Type.String(), Type.Integer()),
  createdAt: Timestamp,
});
export type Campaign = Static<typeof Campaign>;

export const ReportQuery = Type.Object({
  organizationId: Type.Optional(Id),
  roundId: Type.Optional(Id),
  from: Type.Optional(IsoDate),
  to: Type.Optional(IsoDate),
});
export type ReportQuery = Static<typeof ReportQuery>;

export const ProgramReport = Type.Object({
  seen: Type.Integer(),
  operated: Type.Integer(),
  notOperated: Type.Integer(),
  byProcedure: Type.Array(Type.Object({ code: Type.String(), count: Type.Integer() })),
  holdsByReason: Type.Array(Type.Object({ code: Type.String(), count: Type.Integer() })),
  notOperatedByReason: Type.Array(Type.Object({ code: Type.String(), count: Type.Integer() })),
  complications: Type.Array(
    Type.Object({ caseId: Id, patientName: Type.String(), text: Type.String() }),
  ),
  byStatus: Type.Array(Type.Object({ status: Type.String(), count: Type.Integer() })),
});
export type ProgramReport = Static<typeof ProgramReport>;

/** Age ranges of the age report: < 1, 1–<3, 3–<10, 10–<18 and ≥ 18 years. */
export const AGE_RANGES = ['under_1', '1_3', '3_10', '10_18', 'over_18'] as const;
export type AgeRange = (typeof AGE_RANGES)[number];

export function ageRange(years: number): AgeRange {
  if (years < 1) return 'under_1';
  if (years < 3) return '1_3';
  if (years < 10) return '3_10';
  if (years < 18) return '10_18';
  return 'over_18';
}

/**
 * Patients with their age today and the count per age range. With a round or a date range, the
 * patients seen in screening in those rounds; otherwise every patient in scope.
 */
export const AgeReport = Type.Object({
  on: IsoDate,
  total: Type.Integer(),
  byRange: Type.Array(Type.Object({ range: Enum(AGE_RANGES), count: Type.Integer() })),
  patients: Type.Array(
    Type.Object({
      id: Id,
      mrn: Type.String(),
      name: Type.String(),
      birthDate: IsoDate,
      ageYears: Type.Integer(),
      ageMonths: Type.Integer(),
      range: Enum(AGE_RANGES),
    }),
  ),
});
export type AgeReport = Static<typeof AgeReport>;
