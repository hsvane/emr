/**
 * Surgery rounds (plan/16): setup, screening circuit, standard durations, candidates and mission
 * documents. A round belongs to a local organization and optionally names the partner team; it
 * is reachable when either is in the caller's organization scope.
 */
import { and, eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';

import { newId, type Db } from '@mjolnir/db';
import {
  organizations,
  roundCandidates,
  roundDocuments,
  roundProcedureDurations,
  roundStations,
  surgeryRounds,
} from '@mjolnir/db/schema/tenant';
import {
  FIXED_CHART_SECTIONS,
  type CandidatesBody,
  type CreateRoundBody,
  type DurationsBody,
  type PatientSummary,
  type Round,
  type RoundDocument,
  type RoundDocumentBody,
  type RoundListQuery,
  type StationsBody,
  type UpdateRoundBody,
} from '@mjolnir/schemas';

import {
  candidateCounts,
  candidatesOf,
  documentsOf,
  durationOverrides,
  findDocument,
  findRound,
  listRounds,
  stationsOf,
  toRound,
  type RoundRow,
} from './repository.js';
import type { RequestContext } from '../../lib/context.js';
import {
  assertOrgInScope,
  inScope,
  narrowScope,
  orgScope,
  scopeFilter,
} from '../../lib/org-scope.js';
import { AppError } from '../../lib/problem.js';
import { iso } from '../../lib/schemas.js';
import type { UrlDeps } from '../files/service.js';
import { findOrganization, listCatalog } from '../organizations/repository.js';
import { actorId, assertFile, patientInScope, signFiles } from '../patients/access.js';
import { assertCode, fieldError, summariesOf } from '../patients/service.js';

/** Defaults from product SPEC §5 examples (3 tables, 10 min turnover); editable per round. */
const ROUND_DEFAULTS = {
  tablesCount: 3,
  firstCaseTime: '07:00',
  closeTime: '17:00',
  turnoverMinutes: 10,
};

/** The round `id` if its organization (or its partner team) is in scope; 404 otherwise. */
export async function roundInScope(
  ctx: RequestContext,
  id: string,
  db: Db = ctx.db.read,
): Promise<RoundRow> {
  const row = await findRound(db, id);
  const scope = await orgScope(ctx);
  if (
    !row ||
    !(
      inScope(scope, row.organizationId) ||
      (row.partnerOrgId !== null && inScope(scope, row.partnerOrgId))
    )
  ) {
    throw new AppError({ status: 404, code: 'not_found' });
  }
  return row;
}

/** Catalog default minutes per procedure overlaid with the round's own durations. */
export async function effectiveDurations(
  db: Db,
  round: Pick<RoundRow, 'id' | 'organizationId'>,
): Promise<Record<string, number>> {
  const catalog = await listCatalog(db, 'procedure', round.organizationId);
  const out: Record<string, number> = {};
  for (const row of catalog) {
    if (!row.active) continue;
    const minutes = (row.meta as { defaultMinutes?: unknown } | null)?.defaultMinutes;
    out[row.code] = typeof minutes === 'number' ? minutes : 0;
  }
  return { ...out, ...((await durationOverrides(db, [round.id])).get(round.id) ?? {}) };
}

/** Active specialty codes of an organization (its catalog, else the global one). */
export async function specialtyCodes(db: Db, organizationId: string): Promise<string[]> {
  return (await listCatalog(db, 'specialty', organizationId))
    .filter((row) => row.active)
    .map((row) => row.code);
}

export async function roundDtos(db: Db, rows: RoundRow[]): Promise<Round[]> {
  const ids = rows.map((row) => row.id);
  const [stations, counts] = await Promise.all([stationsOf(db, ids), candidateCounts(db, ids)]);
  return Promise.all(
    rows.map(async (row) =>
      toRound(row, {
        candidateCount: counts.get(row.id) ?? 0,
        durations: await effectiveDurations(db, row),
        stations: stations.get(row.id) ?? [],
        specialtyCodes: await specialtyCodes(db, row.organizationId),
      }),
    ),
  );
}

export async function roundDto(db: Db, row: RoundRow): Promise<Round> {
  const [dto] = await roundDtos(db, [row]);
  return dto as Round;
}

/**
 * A mission always has surgery days. A local round may have none (check-ups or data collection
 * only), and then its screening day is the date of the round. Surgery dates go in pairs.
 */
function checkDates(
  round: Pick<
    RoundRow,
    'type' | 'screeningDate' | 'surgeryStartDate' | 'surgeryEndDate' | 'firstCaseTime' | 'closeTime'
  >,
) {
  const { surgeryStartDate: start, surgeryEndDate: end } = round;
  if (!start && (round.type === 'mission' || end))
    throw fieldError('/body/surgeryStartDate', 'required');
  if (!end && (round.type === 'mission' || start))
    throw fieldError('/body/surgeryEndDate', 'required');
  if (!start && !round.screeningDate) throw fieldError('/body/screeningDate', 'required');
  if (start && end && end < start) throw fieldError('/body/surgeryEndDate', 'invalid');
  if (round.closeTime <= round.firstCaseTime) throw fieldError('/body/closeTime', 'invalid');
}

async function checkPartner(
  ctx: RequestContext,
  partnerOrgId: string | null | undefined,
): Promise<void> {
  if (!partnerOrgId) return;
  await assertOrgInScope(ctx, partnerOrgId);
  const org = await findOrganization(ctx.db.read, partnerOrgId);
  if (org?.kind !== 'partner') throw fieldError('/body/partnerOrgId', 'invalid');
}

/** The screening circuit of a new round: the catalog stations, `mission_only` off for local rounds. */
async function defaultStations(db: Db, round: Pick<RoundRow, 'id' | 'organizationId' | 'type'>) {
  const catalog = await listCatalog(db, 'screening_station', round.organizationId);
  return catalog
    .filter((row) => row.active)
    .map((row, index) => {
      const meta = (row.meta ?? {}) as {
        kind?: string;
        missionOnly?: boolean;
        chartSection?: unknown;
      };
      return {
        id: newId(),
        roundId: round.id,
        code: row.code,
        labels: row.labels,
        kind: meta.kind === 'optional' ? ('optional' as const) : ('required' as const),
        active: !(meta.missionOnly && round.type === 'local'),
        sort: index,
        isCustom: false,
        chartSection: typeof meta.chartSection === 'string' ? meta.chartSection : null,
      };
    });
}

// --- rounds ---------------------------------------------------------------------------------

export async function list(request: FastifyRequest, query: RoundListQuery): Promise<Round[]> {
  const ctx = request.ctx;
  const scope = narrowScope(await orgScope(ctx), query.organizationId);
  // A partner team sees the rounds it runs even when filtering by its own organization.
  const rows = await listRounds(ctx.db.read, {
    scope: query.organizationId ? undefined : scopeFilter(surgeryRounds.organizationId, scope),
    ...(query.organizationId ? { organizationId: query.organizationId } : {}),
    ...(query.status ? { status: query.status } : {}),
  });
  if (query.organizationId && !inScope(await orgScope(ctx), query.organizationId)) return [];
  return roundDtos(ctx.db.read, rows);
}

export async function get(request: FastifyRequest, id: string): Promise<Round> {
  const ctx = request.ctx;
  return roundDto(ctx.db.read, await roundInScope(ctx, id));
}

export async function create(request: FastifyRequest, body: CreateRoundBody): Promise<Round> {
  const ctx = request.ctx;
  await assertOrgInScope(ctx, body.organizationId);
  const org = await findOrganization(ctx.db.read, body.organizationId);
  if (org?.kind !== 'local') throw fieldError('/body/organizationId', 'invalid');
  await checkPartner(ctx, body.partnerOrgId);
  if (body.cityMunicipalityCode) {
    await assertCode(
      ctx,
      'municipality',
      body.cityMunicipalityCode,
      body.organizationId,
      '/body/cityMunicipalityCode',
    );
  }
  const now = new Date();
  const row: RoundRow = {
    id: newId(),
    organizationId: body.organizationId,
    partnerOrgId: body.partnerOrgId ?? null,
    type: body.type,
    name: body.name,
    hospital: body.hospital,
    cityMunicipalityCode: body.cityMunicipalityCode ?? org.cityMunicipalityCode ?? null,
    screeningDate: body.screeningDate ?? null,
    surgeryStartDate: body.surgeryStartDate ?? null,
    surgeryEndDate: body.surgeryEndDate ?? null,
    tablesCount: body.tablesCount ?? ROUND_DEFAULTS.tablesCount,
    firstCaseTime: body.firstCaseTime ?? ROUND_DEFAULTS.firstCaseTime,
    closeTime: body.closeTime ?? ROUND_DEFAULTS.closeTime,
    turnoverMinutes: body.turnoverMinutes ?? ROUND_DEFAULTS.turnoverMinutes,
    status: body.status ?? 'planning',
    createdAt: now,
    updatedAt: now,
  };
  checkDates(row);
  await ctx.db.transaction(async (tx) => {
    await tx.insert(surgeryRounds).values(row);
    const stations = await defaultStations(tx, row);
    if (stations.length > 0) await tx.insert(roundStations).values(stations);
    await ctx.audit({
      action: 'rounds.create',
      entityType: 'surgery_round',
      entityId: row.id,
      after: row,
    });
  });
  return roundDto(ctx.db.write, row);
}

export async function update(
  request: FastifyRequest,
  id: string,
  body: UpdateRoundBody,
): Promise<Round> {
  const ctx = request.ctx;
  const before = await roundInScope(ctx, id, ctx.db.write);
  if (body.partnerOrgId !== undefined) await checkPartner(ctx, body.partnerOrgId);
  if (body.cityMunicipalityCode) {
    await assertCode(
      ctx,
      'municipality',
      body.cityMunicipalityCode,
      before.organizationId,
      '/body/cityMunicipalityCode',
    );
  }
  const patch = Object.fromEntries(
    Object.entries(body).filter(([, value]) => value !== undefined),
  ) as Partial<RoundRow>;
  const after: RoundRow = { ...before, ...patch, updatedAt: new Date() };
  checkDates(after);
  await ctx.db.transaction(async (tx) => {
    await tx
      .update(surgeryRounds)
      .set({ ...patch, updatedAt: after.updatedAt })
      .where(eq(surgeryRounds.id, id));
    await ctx.audit({
      action: 'rounds.update',
      entityType: 'surgery_round',
      entityId: id,
      before,
      after,
    });
  });
  return roundDto(ctx.db.write, after);
}

export async function putDurations(
  request: FastifyRequest,
  id: string,
  body: DurationsBody,
): Promise<Round> {
  const ctx = request.ctx;
  const round = await roundInScope(ctx, id, ctx.db.write);
  const known = new Set(
    (await listCatalog(ctx.db.read, 'procedure', round.organizationId)).map((row) => row.code),
  );
  const unknown = Object.keys(body.durations).filter((code) => !known.has(code));
  if (unknown.length > 0) {
    throw new AppError({
      status: 422,
      code: 'validation_failed',
      errors: unknown.map((code) => ({
        path: '/body/durations',
        code: 'unknown_code',
        message: code,
      })),
    });
  }
  const before = await effectiveDurations(ctx.db.write, round);
  await ctx.db.transaction(async (tx) => {
    await tx.delete(roundProcedureDurations).where(eq(roundProcedureDurations.roundId, id));
    const rows = Object.entries(body.durations).map(([procedureCode, minutes]) => ({
      roundId: id,
      procedureCode,
      minutes,
    }));
    if (rows.length > 0) await tx.insert(roundProcedureDurations).values(rows);
    await ctx.audit({
      action: 'rounds.durations',
      entityType: 'surgery_round',
      entityId: id,
      before,
      after: body.durations,
    });
  });
  return roundDto(ctx.db.write, round);
}

export async function putStations(
  request: FastifyRequest,
  id: string,
  body: StationsBody,
): Promise<Round> {
  const ctx = request.ctx;
  const round = await roundInScope(ctx, id, ctx.db.write);
  const codes = body.stations.map((station) => station.code);
  if (new Set(codes).size !== codes.length) throw fieldError('/body/stations', 'uniqueItems');
  const catalogCodes = new Set(
    (await listCatalog(ctx.db.read, 'screening_station', round.organizationId)).map(
      (row) => row.code,
    ),
  );
  const sections = new Set<string>([
    ...FIXED_CHART_SECTIONS,
    ...(await specialtyCodes(ctx.db.read, round.organizationId)),
  ]);
  body.stations.forEach((station, index) => {
    if (station.chartSection && !sections.has(station.chartSection)) {
      throw fieldError(
        `/body/stations/${index}/chartSection`,
        'unknown_code',
        station.chartSection,
      );
    }
  });
  const before = (await stationsOf(ctx.db.write, [id])).get(id) ?? [];
  await ctx.db.transaction(async (tx) => {
    await tx.delete(roundStations).where(eq(roundStations.roundId, id));
    await tx.insert(roundStations).values(
      body.stations.map((station, index) => ({
        id: newId(),
        roundId: id,
        code: station.code,
        labels: station.labels,
        kind: station.kind,
        active: station.active,
        sort: index,
        isCustom: !catalogCodes.has(station.code),
        chartSection: station.chartSection ?? null,
      })),
    );
    await ctx.audit({
      action: 'rounds.stations',
      entityType: 'surgery_round',
      entityId: id,
      before: before.map((s) => ({
        code: s.code,
        active: s.active,
        kind: s.kind,
        chartSection: s.chartSection,
      })),
      after: body.stations.map((s) => ({
        code: s.code,
        active: s.active,
        kind: s.kind,
        chartSection: s.chartSection ?? null,
      })),
    });
  });
  return roundDto(ctx.db.write, round);
}

export async function resetStations(request: FastifyRequest, id: string): Promise<Round> {
  const ctx = request.ctx;
  const round = await roundInScope(ctx, id, ctx.db.write);
  await ctx.db.transaction(async (tx) => {
    await tx.delete(roundStations).where(eq(roundStations.roundId, id));
    const stations = await defaultStations(tx, round);
    if (stations.length > 0) await tx.insert(roundStations).values(stations);
    await ctx.audit({ action: 'rounds.stations_reset', entityType: 'surgery_round', entityId: id });
  });
  return roundDto(ctx.db.write, round);
}

// --- candidates -----------------------------------------------------------------------------

export interface CandidateDto {
  patient: PatientSummary;
  source: 'preloaded' | 'walk_in';
  addedAt: string;
}

/** City of the round for the "out of town" flag (falls back to the organization's city). */
export async function roundCity(db: Db, round: RoundRow): Promise<string | null> {
  if (round.cityMunicipalityCode) return round.cityMunicipalityCode;
  const [org] = await db
    .select({ city: organizations.cityMunicipalityCode })
    .from(organizations)
    .where(eq(organizations.id, round.organizationId));
  return org?.city ?? null;
}

export async function candidates(
  request: FastifyRequest,
  urls: UrlDeps,
  id: string,
): Promise<CandidateDto[]> {
  const ctx = request.ctx;
  const round = await roundInScope(ctx, id);
  const rows = await candidatesOf(ctx.db.read, id);
  const summaries = await summariesOf(
    ctx,
    urls,
    rows.map((row) => row.patientId),
    await roundCity(ctx.db.read, round),
  );
  return rows.flatMap((row) => {
    const patient = summaries.get(row.patientId);
    return patient ? [{ patient, source: row.source, addedAt: iso(row.addedAt) }] : [];
  });
}

/** Adds a patient as a candidate inside `tx` (idempotent); audited by the caller. */
export async function addCandidate(
  tx: Db,
  roundId: string,
  patientId: string,
  source: 'preloaded' | 'walk_in',
): Promise<boolean> {
  const [existing] = await tx
    .select({ id: roundCandidates.patientId })
    .from(roundCandidates)
    .where(and(eq(roundCandidates.roundId, roundId), eq(roundCandidates.patientId, patientId)))
    .limit(1);
  if (existing) return false;
  await tx.insert(roundCandidates).values({ roundId, patientId, source, addedAt: new Date() });
  return true;
}

export async function addCandidates(
  request: FastifyRequest,
  urls: UrlDeps,
  id: string,
  body: CandidatesBody,
): Promise<CandidateDto[]> {
  const ctx = request.ctx;
  if (!ctx.can('rounds.manage')) ctx.require('patients.write');
  await roundInScope(ctx, id, ctx.db.write);
  const unique = [...new Set(body.patientIds)];
  for (const patientId of unique) await patientInScope(ctx, patientId, ctx.db.write);
  await ctx.db.transaction(async (tx) => {
    const added: string[] = [];
    for (const patientId of unique) {
      if (await addCandidate(tx, id, patientId, 'preloaded')) added.push(patientId);
    }
    if (added.length > 0) {
      await ctx.audit({
        action: 'rounds.candidates_add',
        entityType: 'surgery_round',
        entityId: id,
        after: { patientIds: added },
      });
    }
  });
  return candidates(request, urls, id);
}

export async function removeCandidate(
  request: FastifyRequest,
  id: string,
  patientId: string,
): Promise<void> {
  const ctx = request.ctx;
  if (!ctx.can('rounds.manage')) ctx.require('patients.write');
  await roundInScope(ctx, id, ctx.db.write);
  await patientInScope(ctx, patientId, ctx.db.write);
  await ctx.db.transaction(async (tx) => {
    await tx
      .delete(roundCandidates)
      .where(and(eq(roundCandidates.roundId, id), eq(roundCandidates.patientId, patientId)));
    await ctx.audit({
      action: 'rounds.candidates_remove',
      entityType: 'surgery_round',
      entityId: id,
      before: { patientId },
    });
  });
}

// --- documents ------------------------------------------------------------------------------

function documentKind(mime: string): RoundDocument['kind'] {
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  return 'other';
}

export async function documents(
  request: FastifyRequest,
  urls: UrlDeps,
  id: string,
): Promise<RoundDocument[]> {
  const ctx = request.ctx;
  await roundInScope(ctx, id);
  const rows = await documentsOf(ctx.db.read, id);
  const signed = await signFiles(
    ctx,
    urls,
    rows.map((row) => row.doc.fileId),
  );
  return rows.map((row) => ({
    id: row.doc.id,
    fileId: row.doc.fileId,
    url: signed.get(row.doc.fileId)?.url ?? null,
    mime: row.mime,
    size: Number(row.size),
    kind: row.doc.kind,
    categoryCode: row.doc.categoryCode,
    title: row.doc.title,
    uploadedBy: row.doc.uploadedBy,
    uploadedByName: row.uploadedByName,
    createdAt: iso(row.doc.createdAt),
  }));
}

export async function addDocument(
  request: FastifyRequest,
  urls: UrlDeps,
  id: string,
  body: RoundDocumentBody,
): Promise<RoundDocument> {
  const ctx = request.ctx;
  const round = await roundInScope(ctx, id, ctx.db.write);
  await assertFile(ctx, body.fileId, '/body/fileId');
  await assertCode(
    ctx,
    'document_category',
    body.categoryCode,
    round.organizationId,
    '/body/categoryCode',
  );
  const file = (await signFiles(ctx, urls, [body.fileId])).get(body.fileId);
  const row = {
    id: newId(),
    roundId: id,
    fileId: body.fileId,
    kind: documentKind(file?.mime ?? ''),
    categoryCode: body.categoryCode,
    title: body.title,
    uploadedBy: actorId(ctx),
    createdAt: new Date(),
  };
  await ctx.db.transaction(async (tx) => {
    await tx.insert(roundDocuments).values(row);
    await ctx.audit({
      action: 'round_documents.create',
      entityType: 'round_document',
      entityId: row.id,
      after: row,
    });
  });
  const created = (await documents(request, urls, id)).find((doc) => doc.id === row.id);
  if (!created) throw new AppError({ status: 404, code: 'not_found' });
  return created;
}

export async function removeDocument(request: FastifyRequest, documentId: string): Promise<void> {
  const ctx = request.ctx;
  const row = await findDocument(ctx.db.write, documentId);
  if (!row) throw new AppError({ status: 404, code: 'not_found' });
  await roundInScope(ctx, row.roundId, ctx.db.write);
  await ctx.db.transaction(async (tx) => {
    await tx.delete(roundDocuments).where(eq(roundDocuments.id, documentId));
    await ctx.audit({
      action: 'round_documents.delete',
      entityType: 'round_document',
      entityId: documentId,
      before: row,
    });
  });
}
