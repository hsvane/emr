/**
 * Rounds, screening and planning queries (plan/16). Every function takes a `Db` from `ctx.db`;
 * the organization scope is checked by the service on the round before any of these run.
 */
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import type { Db } from '@mjolnir/db';
import {
  files,
  observations,
  patientAllergies,
  roundCandidates,
  roundDocuments,
  roundProcedureDurations,
  roundStations,
  screeningStationEvents,
  screeningVisits,
  surgeryCaseProcedures,
  surgeryCases,
  surgeryRounds,
  users,
} from '@mjolnir/db/schema/tenant';
import { defaultChartSection, type Round, type RoundStation } from '@mjolnir/schemas';

export type RoundRow = typeof surgeryRounds.$inferSelect;
export type StationRow = typeof roundStations.$inferSelect;
export type VisitRow = typeof screeningVisits.$inferSelect;
export type CaseRow = typeof surgeryCases.$inferSelect;
export type CaseProcedureRow = typeof surgeryCaseProcedures.$inferSelect;

/** LOINC body weight, the observation the daily plan prints. */
export const WEIGHT_CODE = '29463-7';

/** `specialtyCodes`: the organization's specialty catalog, to derive an unset chart section. */
export function toStation(row: StationRow, specialtyCodes: readonly string[]): RoundStation {
  return {
    id: row.id,
    code: row.code,
    labels: row.labels,
    kind: row.kind,
    active: row.active,
    sort: row.sort,
    isCustom: row.isCustom,
    chartSection: row.chartSection ?? defaultChartSection(row.code, specialtyCodes),
    chartSectionSet: row.chartSection !== null,
  };
}

export function toRound(
  row: RoundRow,
  extras: {
    candidateCount: number;
    durations: Record<string, number>;
    stations: StationRow[];
    specialtyCodes: readonly string[];
  },
): Round {
  return {
    id: row.id,
    organizationId: row.organizationId,
    partnerOrgId: row.partnerOrgId,
    type: row.type,
    name: row.name,
    hospital: row.hospital,
    cityMunicipalityCode: row.cityMunicipalityCode,
    screeningDate: row.screeningDate,
    surgeryStartDate: row.surgeryStartDate,
    surgeryEndDate: row.surgeryEndDate,
    tablesCount: row.tablesCount,
    firstCaseTime: row.firstCaseTime,
    closeTime: row.closeTime,
    turnoverMinutes: row.turnoverMinutes,
    status: row.status,
    candidateCount: extras.candidateCount,
    durations: extras.durations,
    stations: extras.stations.map((station) => toStation(station, extras.specialtyCodes)),
  };
}

// --- rounds ---------------------------------------------------------------------------------

export async function listRounds(
  db: Db,
  filter: { scope: SQL | undefined; organizationId?: string; status?: RoundRow['status'] },
): Promise<RoundRow[]> {
  return (
    db
      .select()
      .from(surgeryRounds)
      .where(
        and(
          filter.scope,
          filter.organizationId
            ? or(
                eq(surgeryRounds.organizationId, filter.organizationId),
                eq(surgeryRounds.partnerOrgId, filter.organizationId),
              )
            : undefined,
          filter.status ? eq(surgeryRounds.status, filter.status) : undefined,
        ),
      )
      // A local round without surgery dates sorts by its screening day (COALESCE is portable).
      .orderBy(
        desc(sql`coalesce(${surgeryRounds.surgeryStartDate}, ${surgeryRounds.screeningDate})`),
        asc(surgeryRounds.id),
      )
      .limit(200)
  );
}

export async function findRound(db: Db, id: string): Promise<RoundRow | null> {
  const [row] = await db.select().from(surgeryRounds).where(eq(surgeryRounds.id, id)).limit(1);
  return row ?? null;
}

export async function stationsOf(db: Db, roundIds: string[]): Promise<Map<string, StationRow[]>> {
  const map = new Map<string, StationRow[]>();
  if (roundIds.length === 0) return map;
  const rows = await db
    .select()
    .from(roundStations)
    .where(inArray(roundStations.roundId, roundIds))
    .orderBy(asc(roundStations.sort));
  for (const row of rows) map.set(row.roundId, [...(map.get(row.roundId) ?? []), row]);
  return map;
}

export async function durationOverrides(
  db: Db,
  roundIds: string[],
): Promise<Map<string, Record<string, number>>> {
  const map = new Map<string, Record<string, number>>();
  if (roundIds.length === 0) return map;
  const rows = await db
    .select()
    .from(roundProcedureDurations)
    .where(inArray(roundProcedureDurations.roundId, roundIds));
  for (const row of rows) {
    map.set(row.roundId, { ...(map.get(row.roundId) ?? {}), [row.procedureCode]: row.minutes });
  }
  return map;
}

export async function candidateCounts(db: Db, roundIds: string[]): Promise<Map<string, number>> {
  if (roundIds.length === 0) return new Map();
  const rows = await db
    .select({ roundId: roundCandidates.roundId, n: count() })
    .from(roundCandidates)
    .where(inArray(roundCandidates.roundId, roundIds))
    .groupBy(roundCandidates.roundId);
  return new Map(rows.map((row) => [row.roundId, Number(row.n)]));
}

// --- candidates -----------------------------------------------------------------------------

export async function candidatesOf(db: Db, roundId: string) {
  return db
    .select()
    .from(roundCandidates)
    .where(eq(roundCandidates.roundId, roundId))
    .orderBy(asc(roundCandidates.addedAt));
}

export async function isCandidate(db: Db, roundId: string, patientId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: roundCandidates.patientId })
    .from(roundCandidates)
    .where(and(eq(roundCandidates.roundId, roundId), eq(roundCandidates.patientId, patientId)))
    .limit(1);
  return Boolean(row);
}

// --- screening ------------------------------------------------------------------------------

export async function visitsOf(db: Db, roundId: string): Promise<VisitRow[]> {
  return db
    .select()
    .from(screeningVisits)
    .where(eq(screeningVisits.roundId, roundId))
    .orderBy(asc(screeningVisits.arrivedAt));
}

export async function findVisit(db: Db, id: string): Promise<VisitRow | null> {
  const [row] = await db.select().from(screeningVisits).where(eq(screeningVisits.id, id)).limit(1);
  return row ?? null;
}

export async function findVisitOf(
  db: Db,
  roundId: string,
  patientId: string,
): Promise<VisitRow | null> {
  const [row] = await db
    .select()
    .from(screeningVisits)
    .where(and(eq(screeningVisits.roundId, roundId), eq(screeningVisits.patientId, patientId)))
    .limit(1);
  return row ?? null;
}

/** Station codes each visit went through, in order. */
export async function visitedStations(db: Db, visitIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (visitIds.length === 0) return map;
  const rows = await db
    .select({ visitId: screeningStationEvents.visitId, code: screeningStationEvents.stationCode })
    .from(screeningStationEvents)
    .where(inArray(screeningStationEvents.visitId, visitIds))
    .orderBy(asc(screeningStationEvents.startedAt), asc(screeningStationEvents.id));
  for (const row of rows) map.set(row.visitId, [...(map.get(row.visitId) ?? []), row.code]);
  return map;
}

/** Stations of each visit whose event is finished (the station's data was saved). */
export async function coveredStations(db: Db, visitIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (visitIds.length === 0) return map;
  const rows = await db
    .select({ visitId: screeningStationEvents.visitId, code: screeningStationEvents.stationCode })
    .from(screeningStationEvents)
    .where(
      and(
        inArray(screeningStationEvents.visitId, visitIds),
        isNotNull(screeningStationEvents.finishedAt),
      ),
    )
    .orderBy(asc(screeningStationEvents.finishedAt), asc(screeningStationEvents.id));
  for (const row of rows) {
    const list = map.get(row.visitId) ?? [];
    if (!list.includes(row.code)) map.set(row.visitId, [...list, row.code]);
  }
  return map;
}

/** The visit holding a QR card in a round (exact, case-sensitive match). */
export async function findVisitByCard(
  db: Db,
  roundId: string,
  cardCode: string,
): Promise<VisitRow | null> {
  const [row] = await db
    .select()
    .from(screeningVisits)
    .where(and(eq(screeningVisits.roundId, roundId), eq(screeningVisits.cardCode, cardCode)))
    .limit(1);
  // MariaDB compares with a case-insensitive collation: re-check the exact code here.
  return row && row.cardCode === cardCode ? row : null;
}

/** Closes the open station event of a visit (if any). */
export async function finishOpenEvent(
  db: Db,
  visitId: string,
  at: Date,
  notes: string | null,
): Promise<void> {
  await db
    .update(screeningStationEvents)
    .set({ finishedAt: at, ...(notes ? { notes } : {}) })
    .where(
      and(eq(screeningStationEvents.visitId, visitId), isNull(screeningStationEvents.finishedAt)),
    );
}

// --- planning -------------------------------------------------------------------------------

export async function casesOf(db: Db, roundId: string): Promise<CaseRow[]> {
  return db
    .select()
    .from(surgeryCases)
    .where(eq(surgeryCases.roundId, roundId))
    .orderBy(asc(surgeryCases.caseDate), asc(surgeryCases.tableNo), asc(surgeryCases.sort));
}

export async function findCase(db: Db, id: string): Promise<CaseRow | null> {
  const [row] = await db.select().from(surgeryCases).where(eq(surgeryCases.id, id)).limit(1);
  return row ?? null;
}

/** The live (not "not operated") case of a patient in a round, if any. */
export async function liveCaseOf(
  db: Db,
  roundId: string,
  patientId: string,
): Promise<CaseRow | null> {
  const [row] = await db
    .select()
    .from(surgeryCases)
    .where(
      and(
        eq(surgeryCases.roundId, roundId),
        eq(surgeryCases.patientId, patientId),
        ne(surgeryCases.status, 'not_operated'),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Planned cases of one table on one day, in board order. */
export async function slotCases(
  db: Db,
  roundId: string,
  caseDate: string,
  tableNo: number,
): Promise<CaseRow[]> {
  return db
    .select()
    .from(surgeryCases)
    .where(
      and(
        eq(surgeryCases.roundId, roundId),
        eq(surgeryCases.caseDate, caseDate),
        eq(surgeryCases.tableNo, tableNo),
        ne(surgeryCases.status, 'not_operated'),
      ),
    )
    .orderBy(asc(surgeryCases.sort), asc(surgeryCases.id));
}

export async function proceduresOf(
  db: Db,
  caseIds: string[],
): Promise<Map<string, CaseProcedureRow[]>> {
  const map = new Map<string, CaseProcedureRow[]>();
  if (caseIds.length === 0) return map;
  const rows = await db
    .select()
    .from(surgeryCaseProcedures)
    .where(inArray(surgeryCaseProcedures.caseId, caseIds));
  for (const row of rows) map.set(row.caseId, [...(map.get(row.caseId) ?? []), row]);
  return map;
}

/** Latest body weight per patient (`value unit`). */
export async function latestWeights(db: Db, patientIds: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (patientIds.length === 0) return map;
  const rows = await db
    .select({
      patientId: observations.patientId,
      value: observations.value,
      unit: observations.unit,
    })
    .from(observations)
    .where(and(inArray(observations.patientId, patientIds), eq(observations.code, WEIGHT_CODE)))
    .orderBy(desc(observations.effectiveAt));
  for (const row of rows) {
    if (!map.has(row.patientId))
      map.set(row.patientId, [row.value, row.unit].filter(Boolean).join(' '));
  }
  return map;
}

export async function activeAllergies(
  db: Db,
  patientIds: string[],
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (patientIds.length === 0) return map;
  const rows = await db
    .select({ patientId: patientAllergies.patientId, substance: patientAllergies.substance })
    .from(patientAllergies)
    .where(
      and(inArray(patientAllergies.patientId, patientIds), eq(patientAllergies.status, 'active')),
    );
  for (const row of rows)
    map.set(row.patientId, [...(map.get(row.patientId) ?? []), row.substance]);
  return map;
}

// --- documents ------------------------------------------------------------------------------

export async function documentsOf(db: Db, roundId: string) {
  return db
    .select({
      doc: roundDocuments,
      mime: files.mime,
      size: files.size,
      uploadedByName: users.name,
    })
    .from(roundDocuments)
    .innerJoin(files, eq(files.id, roundDocuments.fileId))
    .leftJoin(users, eq(users.id, roundDocuments.uploadedBy))
    .where(and(eq(roundDocuments.roundId, roundId), isNull(files.deletedAt)))
    .orderBy(desc(roundDocuments.createdAt));
}

export async function findDocument(db: Db, id: string) {
  const [row] = await db.select().from(roundDocuments).where(eq(roundDocuments.id, id)).limit(1);
  return row ?? null;
}
