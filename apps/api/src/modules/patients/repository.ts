/**
 * Patients, contacts, identifiers, conditions, allergies, candidacy history, next steps,
 * external providers and saved lists (plan/15). Queries never cross the org scope: list
 * functions take the scope filter, single-row functions are called after `patientInScope`.
 */
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import { newId, type Db } from '@mjolnir/db';
import {
  candidacyEvents,
  clinicalNotes,
  externalProviders,
  nextSteps,
  organizations,
  patientAllergies,
  patientConditions,
  patientContacts,
  patientIdentifiers,
  patients,
  roundCandidates,
  savedLists,
  users,
} from '@mjolnir/db/schema/tenant';
import {
  ageGroup,
  ageOn,
  type AgeGroup,
  type NextStep,
  type Patient,
  type PatientSummary,
} from '@mjolnir/schemas';

import type { PatientRow } from './access.js';
import { iso, isoOrNull } from '../../lib/schemas.js';

/** `EXISTS (subquery)` for a raw fragment; drizzle's `exists()` does not parenthesize `sql`. */
function existsSub(query: SQL): SQL {
  return sql`exists (${query})`;
}

export type ContactRow = typeof patientContacts.$inferSelect;
export type NextStepRow = typeof nextSteps.$inferSelect;
export type ConditionRow = typeof patientConditions.$inferSelect;

export function displayName(row: Pick<PatientRow, 'givenNames' | 'family'>): string {
  return `${row.givenNames} ${row.family}`.trim();
}

export function fullFamily(father: string, mother: string | null | undefined): string {
  return [father, mother].filter((part) => part && part.trim()).join(' ');
}

export function isOutOfTown(
  row: Pick<PatientRow, 'municipalityCode'>,
  cityCode: string | null,
): boolean {
  return Boolean(row.municipalityCode && cityCode && row.municipalityCode !== cityCode);
}

export function toPatient(
  row: PatientRow,
  extras: { photoUrl: string | null; outOfTown: boolean; on: string },
): Patient {
  const age = ageOn(row.birthDate, extras.on);
  return {
    id: row.id,
    organizationId: row.organizationId,
    mrn: row.mrn,
    givenNames: row.givenNames,
    fatherFamily: row.fatherFamily,
    motherFamily: row.motherFamily,
    family: row.family,
    nameUse: row.nameUse,
    displayName: displayName(row),
    birthDate: row.birthDate,
    ageYears: age.years,
    ageMonths: age.totalMonths,
    ageGroup: ageGroup(age),
    sex: row.sex,
    phone: row.phone,
    email: row.email,
    preferredLocale: row.preferredLocale,
    interpreterNeeded: row.interpreterNeeded,
    photoFileId: row.photoFileId,
    photoUrl: extras.photoUrl,
    deceasedAt: isoOrNull(row.deceasedAt),
    notes: row.notes,
    notesLocale: row.notesLocale,
    country: row.country,
    regionCode: row.regionCode,
    municipalityCode: row.municipalityCode,
    cityName: row.cityName,
    locality: row.locality,
    addressLine: row.addressLine,
    neighborhoodReference: row.neighborhoodReference,
    postalCode: row.postalCode,
    outOfTown: extras.outOfTown,
    support: {
      lodging: row.needsLodging,
      transport: row.needsTransport,
      financial: row.needsFinancial,
    },
    supportNotes: row.supportNotes,
    candidacyStatus: row.candidacyStatus,
    holdReasonCode: row.holdReasonCode,
    holdNotes: row.holdNotes,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function toNextStep(row: NextStepRow, assigneeName: string | null, on: string): NextStep {
  return {
    id: row.id,
    patientId: row.patientId,
    what: row.what,
    specialtyCode: row.specialtyCode,
    assigneeType: row.assigneeType,
    assigneeUserId: row.assigneeUserId,
    assigneeName,
    externalProviderId: row.externalProviderId,
    dueDate: row.dueDate,
    overdue: row.status === 'open' && row.dueDate !== null && row.dueDate < on,
    status: row.status,
    createdFrom: row.createdFrom,
    doneAt: isoOrNull(row.doneAt),
    doneNote: row.doneNote,
    createdAt: iso(row.createdAt),
  };
}

// --- MRN ------------------------------------------------------------------------------------

/** Next `<prefix>-<year>-<seq>` for the organization; the unique index catches races. */
export async function nextMrn(db: Db, prefix: string, year: number): Promise<string> {
  const base = `${prefix}-${year}-`;
  const [last] = await db
    .select({ mrn: patients.mrn })
    .from(patients)
    .where(like(patients.mrn, `${base}%`))
    .orderBy(desc(patients.mrn))
    .limit(1);
  const seq = last ? Number(last.mrn.slice(base.length)) + 1 : 1;
  return `${base}${String(seq).padStart(4, '0')}`;
}

// --- list -----------------------------------------------------------------------------------

export interface ListFilter {
  scope: SQL | undefined;
  list?: string;
  q?: string;
  specialty?: string;
  ageGroup?: AgeGroup;
  status?: PatientRow['candidacyStatus'];
  roundId?: string;
  on: string;
}

/** `YYYY-MM-DD` that is `years` before `on` (same day). */
function yearsBefore(on: string, years: number): string {
  return `${String(Number(on.slice(0, 4)) - years).padStart(4, '0')}${on.slice(4)}`;
}

function daysBefore(on: string, days: number): string {
  const date = new Date(`${on}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

function inSpecialty(code: string, on: string): SQL {
  return or(
    existsSub(
      sql`select 1 from ${nextSteps} where ${nextSteps.patientId} = ${patients.id} and ${nextSteps.status} = 'open' and ${nextSteps.specialtyCode} = ${code}`,
    ),
    existsSub(
      sql`select 1 from ${clinicalNotes} where ${clinicalNotes.patientId} = ${patients.id} and ${clinicalNotes.specialtyCode} = ${code} and ${clinicalNotes.encounterDate} >= ${daysBefore(on, 365)}`,
    ),
  ) as SQL;
}

function ageGroupFilter(group: AgeGroup, on: string): SQL {
  switch (group) {
    case 'newborn':
      return gte(patients.birthDate, daysBefore(on, 28));
    case 'infant':
      return and(
        gte(patients.birthDate, daysBefore(on, 364)),
        lt(patients.birthDate, daysBefore(on, 28)),
      ) as SQL;
    case 'child':
      return and(
        lte(patients.birthDate, yearsBefore(on, 1)),
        sql`${patients.birthDate} > ${yearsBefore(on, 12)}`,
      ) as SQL;
    case 'adolescent':
      return and(
        lte(patients.birthDate, yearsBefore(on, 12)),
        sql`${patients.birthDate} > ${yearsBefore(on, 18)}`,
      ) as SQL;
    case 'adult':
      return lte(patients.birthDate, yearsBefore(on, 18));
  }
}

function listCondition(list: string, on: string): SQL | undefined {
  if (list.startsWith('round:')) {
    const roundId = list.slice('round:'.length);
    return existsSub(
      sql`select 1 from ${roundCandidates} where ${roundCandidates.patientId} = ${patients.id} and ${roundCandidates.roundId} = ${roundId}`,
    );
  }
  switch (list) {
    case 'active':
      return undefined;
    case 'minors_ready':
      return and(
        eq(patients.candidacyStatus, 'ready'),
        sql`${patients.birthDate} > ${yearsBefore(on, 18)}`,
      );
    case 'on_hold':
      return eq(patients.candidacyStatus, 'on_hold');
    case 'next_step_overdue':
      return existsSub(
        sql`select 1 from ${nextSteps} where ${nextSteps.patientId} = ${patients.id} and ${nextSteps.status} = 'open' and ${nextSteps.dueDate} < ${on}`,
      );
    case 'orthodontics':
      return inSpecialty('orthodontics', on);
    case 'speech_therapy':
      return inSpecialty('speech_therapy', on);
    case 'out_of_town':
      return and(
        isNotNull(patients.municipalityCode),
        isNotNull(organizations.cityMunicipalityCode),
        ne(patients.municipalityCode, organizations.cityMunicipalityCode),
      );
    case 'needs_support':
      return or(
        eq(patients.needsLodging, true),
        eq(patients.needsTransport, true),
        eq(patients.needsFinancial, true),
      );
    default:
      return sql`1 = 0`;
  }
}

function searchCondition(q: string): SQL | undefined {
  const term = q.trim().toLowerCase().replace(/[%_]/g, '');
  if (!term) return undefined;
  const pattern = `%${term}%`;
  const digits = term.replace(/\D/g, '');
  return or(
    like(sql`lower(${patients.family})`, pattern),
    like(sql`lower(${patients.givenNames})`, pattern),
    like(sql`lower(${patients.mrn})`, pattern),
    existsSub(
      sql`select 1 from ${patientContacts} where ${patientContacts.patientId} = ${patients.id} and (lower(${patientContacts.name}) like ${pattern}${
        digits.length >= 4 ? sql` or ${patientContacts.phone} like ${`%${digits}%`}` : sql``
      })`,
    ),
    ...(digits.length >= 4 ? [like(patients.phone, `%${digits}%`)] : []),
  );
}

export async function listPatientRows(
  db: Db,
  filter: ListFilter,
  page: { offset: number; limit: number },
): Promise<{ rows: (PatientRow & { orgCity: string | null })[]; more: boolean }> {
  const conditions = [
    isNull(patients.deletedAt),
    isNull(patients.deceasedAt),
    filter.scope,
    filter.list ? listCondition(filter.list, filter.on) : undefined,
    filter.q ? searchCondition(filter.q) : undefined,
    filter.specialty ? inSpecialty(filter.specialty, filter.on) : undefined,
    filter.ageGroup ? ageGroupFilter(filter.ageGroup, filter.on) : undefined,
    filter.status ? eq(patients.candidacyStatus, filter.status) : undefined,
    filter.roundId ? listCondition(`round:${filter.roundId}`, filter.on) : undefined,
  ].filter((c): c is SQL => c !== undefined);
  const rows = await db
    .select({ patient: patients, orgCity: organizations.cityMunicipalityCode })
    .from(patients)
    .innerJoin(organizations, eq(organizations.id, patients.organizationId))
    .where(and(...conditions))
    .orderBy(asc(patients.family), asc(patients.givenNames), asc(patients.id))
    .limit(page.limit + 1)
    .offset(page.offset);
  return {
    rows: rows.slice(0, page.limit).map((row) => ({ ...row.patient, orgCity: row.orgCity })),
    more: rows.length > page.limit,
  };
}

/** Enriches patient rows into table summaries with a fixed number of queries. */
export async function summarize(
  db: Db,
  rows: (PatientRow & { orgCity: string | null })[],
  options: { on: string; photoUrls: Map<string, string>; cityOverride?: string | null },
): Promise<PatientSummary[]> {
  const ids = rows.map((row) => row.id);
  if (ids.length === 0) return [];
  const [conditions, steps, contacts, notes, doneSteps] = await Promise.all([
    db
      .select()
      .from(patientConditions)
      .where(
        and(
          inArray(patientConditions.patientId, ids),
          eq(patientConditions.isCleftDiagnosis, true),
        ),
      ),
    db
      .select({ step: nextSteps, assignee: users.name })
      .from(nextSteps)
      .leftJoin(users, eq(users.id, nextSteps.assigneeUserId))
      .where(and(inArray(nextSteps.patientId, ids), eq(nextSteps.status, 'open')))
      .orderBy(asc(nextSteps.dueDate), asc(nextSteps.createdAt)),
    db
      .select()
      .from(patientContacts)
      .where(inArray(patientContacts.patientId, ids))
      .orderBy(desc(patientContacts.isLegalGuardian), asc(patientContacts.sort)),
    db
      .select({
        patientId: clinicalNotes.patientId,
        title: clinicalNotes.title,
        specialty: clinicalNotes.specialtyCode,
        at: clinicalNotes.createdAt,
      })
      .from(clinicalNotes)
      .where(inArray(clinicalNotes.patientId, ids))
      .orderBy(desc(clinicalNotes.createdAt)),
    db
      .select({ patientId: nextSteps.patientId, what: nextSteps.what, at: nextSteps.doneAt })
      .from(nextSteps)
      .where(and(inArray(nextSteps.patientId, ids), eq(nextSteps.status, 'done')))
      .orderBy(desc(nextSteps.doneAt)),
  ]);
  const first = <T extends { patientId: string }>(list: T[], id: string) =>
    list.find((item) => item.patientId === id);
  return rows.map((row) => {
    const age = ageOn(row.birthDate, options.on);
    const cleft =
      conditions.find((c) => c.patientId === row.id && c.status !== 'resolved') ??
      first(conditions, row.id);
    const step = steps.find((s) => s.step.patientId === row.id);
    const guardian = contacts.find((c) => c.patientId === row.id);
    const note = first(notes, row.id);
    const done = doneSteps.find((d) => d.patientId === row.id && d.at);
    const lastDone =
      note && (!done?.at || note.at >= done.at)
        ? { text: note.title ?? note.specialty, kind: `note:${note.specialty}`, at: iso(note.at) }
        : done?.at
          ? { text: done.what, kind: 'step', at: iso(done.at) }
          : null;
    const city = options.cityOverride !== undefined ? options.cityOverride : row.orgCity;
    return {
      id: row.id,
      organizationId: row.organizationId,
      mrn: row.mrn,
      displayName: displayName(row),
      birthDate: row.birthDate,
      ageYears: age.years,
      ageMonths: age.totalMonths,
      ageGroup: ageGroup(age),
      sex: row.sex,
      cleftDiagnosis: cleft ? { code: cleft.icd10Code, side: cleft.side } : null,
      candidacyStatus: row.candidacyStatus,
      holdReasonCode: row.holdReasonCode,
      nextStep: step ? toNextStep(step.step, step.assignee, options.on) : null,
      lastDone,
      municipalityCode: row.municipalityCode,
      cityName: row.cityName,
      outOfTown: isOutOfTown(row, city),
      support: {
        lodging: row.needsLodging,
        transport: row.needsTransport,
        financial: row.needsFinancial,
      },
      guardian: guardian
        ? { name: guardian.name, phone: guardian.phone, whatsapp: guardian.whatsapp }
        : null,
      photoUrl: row.photoFileId ? (options.photoUrls.get(row.photoFileId) ?? null) : null,
    };
  });
}

export async function patientRowsByIds(
  db: Db,
  ids: string[],
): Promise<(PatientRow & { orgCity: string | null })[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ patient: patients, orgCity: organizations.cityMunicipalityCode })
    .from(patients)
    .innerJoin(organizations, eq(organizations.id, patients.organizationId))
    .where(and(inArray(patients.id, ids), isNull(patients.deletedAt)));
  return rows.map((row) => ({ ...row.patient, orgCity: row.orgCity }));
}

// --- children -------------------------------------------------------------------------------

export async function contactsOf(db: Db, patientId: string): Promise<ContactRow[]> {
  return db
    .select()
    .from(patientContacts)
    .where(eq(patientContacts.patientId, patientId))
    .orderBy(asc(patientContacts.sort));
}

export async function identifiersOf(db: Db, patientId: string) {
  return db.select().from(patientIdentifiers).where(eq(patientIdentifiers.patientId, patientId));
}

export async function conditionsOf(db: Db, patientId: string): Promise<ConditionRow[]> {
  return db
    .select()
    .from(patientConditions)
    .where(eq(patientConditions.patientId, patientId))
    .orderBy(desc(patientConditions.isCleftDiagnosis), asc(patientConditions.createdAt));
}

export async function allergiesOf(db: Db, patientId: string) {
  return db.select().from(patientAllergies).where(eq(patientAllergies.patientId, patientId));
}

export async function nextStepsOf(db: Db, patientId: string, status?: NextStepRow['status']) {
  return db
    .select({ step: nextSteps, assignee: users.name })
    .from(nextSteps)
    .leftJoin(users, eq(users.id, nextSteps.assigneeUserId))
    .where(
      and(eq(nextSteps.patientId, patientId), status ? eq(nextSteps.status, status) : undefined),
    )
    .orderBy(desc(nextSteps.createdAt));
}

export async function countOpenSteps(db: Db, patientId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(nextSteps)
    .where(and(eq(nextSteps.patientId, patientId), eq(nextSteps.status, 'open')));
  return Number(row?.n ?? 0);
}

export async function findNextStep(db: Db, id: string): Promise<NextStepRow | null> {
  const [row] = await db.select().from(nextSteps).where(eq(nextSteps.id, id)).limit(1);
  return row ?? null;
}

export async function insertNextStep(
  db: Db,
  values: Omit<
    NextStepRow,
    'id' | 'createdAt' | 'updatedAt' | 'doneAt' | 'doneBy' | 'doneNote' | 'status'
  >,
): Promise<NextStepRow> {
  const now = new Date();
  const row: NextStepRow = {
    id: newId(),
    ...values,
    status: 'open',
    doneAt: null,
    doneBy: null,
    doneNote: null,
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(nextSteps).values(row);
  return row;
}

export async function candidacyHistory(db: Db, patientId: string) {
  return db
    .select({ event: candidacyEvents, name: users.name })
    .from(candidacyEvents)
    .leftJoin(users, eq(users.id, candidacyEvents.changedBy))
    .where(eq(candidacyEvents.patientId, patientId))
    .orderBy(desc(candidacyEvents.changedAt));
}

export async function providersOf(db: Db, scope: SQL | undefined) {
  return db.select().from(externalProviders).where(scope).orderBy(asc(externalProviders.name));
}

export async function findProvider(db: Db, id: string) {
  const [row] = await db
    .select()
    .from(externalProviders)
    .where(eq(externalProviders.id, id))
    .limit(1);
  return row ?? null;
}

export async function savedListsOf(db: Db, scope: SQL | undefined, userId: string | null) {
  return db
    .select()
    .from(savedLists)
    .where(
      and(
        scope,
        userId
          ? or(isNull(savedLists.ownerUserId), eq(savedLists.ownerUserId, userId))
          : isNull(savedLists.ownerUserId),
      ),
    )
    .orderBy(asc(savedLists.sort), asc(savedLists.name));
}

export async function findSavedList(db: Db, id: string) {
  const [row] = await db.select().from(savedLists).where(eq(savedLists.id, id)).limit(1);
  return row ?? null;
}
