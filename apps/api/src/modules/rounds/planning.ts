/**
 * OR planning (plan/16, product SPEC §11): the drag-and-drop board, case moves with times
 * recomputed in the backend on every move (`computeSchedule`), procedures and duration
 * adjustments, Not operated / Done, and the printable daily OR plan.
 *
 * Candidacy follows the board: scheduling → `scheduled`, Not operated → back to `ready` with the
 * coded reason, Done → `operated` (all through `applyCandidacy`, so audited and validated).
 */
import { and, eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';

import { newId, type Db } from '@mjolnir/db';
import { surgeryCaseProcedures, surgeryCases } from '@mjolnir/db/schema/tenant';
import {
  caseDuration,
  computeSchedule,
  type DailyPlan,
  type MoveCaseBody,
  type PatientSummary,
  type PlanningBoard,
  type SurgeryCase,
  type UpdateCaseBody,
} from '@mjolnir/schemas';

import {
  activeAllergies,
  candidatesOf,
  casesOf,
  findCase,
  isCandidate,
  latestWeights,
  liveCaseOf,
  proceduresOf,
  slotCases,
  type CaseProcedureRow,
  type CaseRow,
  type RoundRow,
} from './repository.js';
import { effectiveDurations, roundCity, roundDto, roundInScope } from './service.js';
import type { RequestContext } from '../../lib/context.js';
import { AppError } from '../../lib/problem.js';
import { isoOrNull } from '../../lib/schemas.js';
import type { UrlDeps } from '../files/service.js';
import { patientInScope } from '../patients/access.js';
import { applyCandidacy, assertCode, fieldError, summariesOf } from '../patients/service.js';

/** Every surgery day of the round, `YYYY-MM-DD`; none for a local round without surgery. */
export function roundDays(round: Pick<RoundRow, 'surgeryStartDate' | 'surgeryEndDate'>): string[] {
  if (!round.surgeryStartDate || !round.surgeryEndDate) return [];
  const days: string[] = [];
  const cursor = new Date(`${round.surgeryStartDate}T00:00:00Z`);
  const end = new Date(`${round.surgeryEndDate}T00:00:00Z`);
  while (cursor <= end && days.length < 60) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

const scheduleOptions = (round: RoundRow) => ({
  firstCaseTime: round.firstCaseTime,
  closeTime: round.closeTime,
  turnoverMinutes: round.turnoverMinutes,
});

/** Renumbers one (day, table) column and recomputes every planned start in it. */
async function reflow(
  tx: Db,
  round: RoundRow,
  caseDate: string | null,
  tableNo: number | null,
  order?: string[],
) {
  if (!caseDate || tableNo === null) return;
  const rows = await slotCases(tx, round.id, caseDate, tableNo);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const ordered = order
    ? order.flatMap((id) => (byId.has(id) ? [byId.get(id) as CaseRow] : []))
    : rows;
  const schedule = computeSchedule(
    ordered.map((row) => ({ id: row.id, durationMinutes: row.durationMinutes })),
    scheduleOptions(round),
  );
  for (const [index, slot] of schedule.entries()) {
    await tx
      .update(surgeryCases)
      .set({ sort: index, plannedStart: slot.start, updatedAt: new Date() })
      .where(eq(surgeryCases.id, slot.id));
  }
}

async function caseDtos(
  ctx: RequestContext,
  urls: UrlDeps,
  round: RoundRow,
  rows: CaseRow[],
  db: Db = ctx.db.read,
): Promise<SurgeryCase[]> {
  const city = await roundCity(db, round);
  const [summaries, procedures] = await Promise.all([
    summariesOf(
      ctx,
      urls,
      rows.map((row) => row.patientId),
      city,
    ),
    proceduresOf(
      db,
      rows.map((row) => row.id),
    ),
  ]);
  // End times and overrun come from the same pure schedule the panel mirrors.
  const slots = new Map<string, { end: string; overrun: boolean }>();
  const columns = new Map<string, CaseRow[]>();
  for (const row of rows) {
    if (row.status === 'not_operated' || !row.caseDate || row.tableNo === null) continue;
    const key = `${row.caseDate}|${row.tableNo}`;
    columns.set(key, [...(columns.get(key) ?? []), row]);
  }
  for (const column of columns.values()) {
    column.sort((a, b) => a.sort - b.sort);
    for (const slot of computeSchedule(column, scheduleOptions(round))) {
      slots.set(slot.id, { end: slot.end, overrun: slot.overrun });
    }
  }
  return rows.flatMap((row) => {
    const patient = summaries.get(row.patientId);
    if (!patient) return [];
    const slot = slots.get(row.id);
    return [
      {
        id: row.id,
        patient,
        caseDate: row.caseDate,
        tableNo: row.tableNo,
        sort: row.sort,
        plannedStart: row.status === 'not_operated' ? null : row.plannedStart,
        plannedEnd: slot?.end ?? null,
        overrun: slot?.overrun ?? false,
        durationMinutes: row.durationMinutes,
        durationAdjusted: row.durationAdjusted,
        adjustReason: row.adjustReason,
        procedures: (procedures.get(row.id) ?? []).map((p) => ({
          code: p.procedureCode,
          minutes: p.minutes,
        })),
        status: row.status,
        notOperatedReason: row.notOperatedReason,
        clearedAt: isoOrNull(row.clearedAt),
      },
    ];
  });
}

export async function caseDto(
  ctx: RequestContext,
  urls: UrlDeps,
  round: RoundRow,
  row: CaseRow,
  db?: Db,
) {
  const [dto] = await caseDtos(ctx, urls, round, [row], db);
  if (!dto) throw new AppError({ status: 404, code: 'not_found' });
  return dto;
}

/** Ready candidates without a live case, out-of-town patients first (product SPEC §11). */
async function readyList(
  ctx: RequestContext,
  urls: UrlDeps,
  round: RoundRow,
  cases: CaseRow[],
): Promise<PatientSummary[]> {
  const live = new Set(
    cases.filter((row) => row.status !== 'not_operated').map((row) => row.patientId),
  );
  const candidates = (await candidatesOf(ctx.db.read, round.id)).filter(
    (row) => !live.has(row.patientId),
  );
  const summaries = await summariesOf(
    ctx,
    urls,
    candidates.map((row) => row.patientId),
    await roundCity(ctx.db.read, round),
  );
  return [...summaries.values()]
    .filter((summary) => summary.candidacyStatus === 'ready')
    .sort(
      (a, b) =>
        Number(b.outOfTown) - Number(a.outOfTown) || a.displayName.localeCompare(b.displayName),
    );
}

export async function planningBoard(
  request: FastifyRequest,
  urls: UrlDeps,
  roundId: string,
  date?: string,
): Promise<PlanningBoard> {
  const ctx = request.ctx;
  const round = await roundInScope(ctx, roundId);
  const all = await casesOf(ctx.db.read, roundId);
  const onBoard = all.filter(
    (row) => row.status !== 'not_operated' && (!date || row.caseDate === date),
  );
  return {
    round: await roundDto(ctx.db.read, round),
    days: roundDays(round),
    ready: await readyList(ctx, urls, round, all),
    cases: await caseDtos(ctx, urls, round, onBoard),
  };
}

async function procedureRows(
  ctx: RequestContext,
  round: RoundRow,
  requested: { code: string; minutes?: number | undefined }[],
): Promise<{ procedureCode: string; minutes: number }[]> {
  const durations = await effectiveDurations(ctx.db.read, round);
  const codes = requested.map((p) => p.code);
  if (new Set(codes).size !== codes.length) throw fieldError('/body/procedures', 'uniqueItems');
  return requested.map((p, index) => {
    const standard = durations[p.code];
    if (standard === undefined)
      throw fieldError(`/body/procedures/${index}/code`, 'unknown_code', p.code);
    return { procedureCode: p.code, minutes: p.minutes ?? standard };
  });
}

/**
 * Drops a case (or a ready patient, creating the case) at `index` of a (day, table) column, then
 * recomputes the times of the column it left and of the one it joined.
 */
export async function move(
  request: FastifyRequest,
  urls: UrlDeps,
  roundId: string,
  body: MoveCaseBody,
): Promise<PlanningBoard> {
  const ctx = request.ctx;
  const round = await roundInScope(ctx, roundId, ctx.db.write);
  if (body.tableNo > round.tablesCount) throw fieldError('/body/tableNo', 'maximum');
  if (!roundDays(round).includes(body.caseDate)) throw fieldError('/body/caseDate', 'invalid');
  if (Boolean(body.caseId) === Boolean(body.patientId))
    throw fieldError('/body/caseId', 'required');

  let existing: CaseRow | null = null;
  let newCase: {
    patientId: string;
    procedures: { procedureCode: string; minutes: number }[];
  } | null = null;
  if (body.caseId) {
    existing = await findCase(ctx.db.write, body.caseId);
    if (!existing || existing.roundId !== roundId)
      throw new AppError({ status: 404, code: 'not_found' });
    if (existing.status !== 'planned') {
      throw new AppError({ status: 409, code: 'conflict', detail: `case is ${existing.status}` });
    }
  } else {
    const patientId = body.patientId as string;
    const patient = await patientInScope(ctx, patientId, ctx.db.write);
    if (!(await isCandidate(ctx.db.write, roundId, patientId)))
      throw fieldError('/body/patientId', 'invalid');
    if (await liveCaseOf(ctx.db.write, roundId, patientId)) {
      throw new AppError({ status: 409, code: 'conflict', detail: 'patient already has a case' });
    }
    if (patient.candidacyStatus !== 'ready') {
      throw new AppError({
        status: 409,
        code: 'invalid_transition',
        detail: `${patient.candidacyStatus} → scheduled`,
      });
    }
    if (!body.procedures) throw fieldError('/body/procedures', 'required');
    newCase = {
      patientId,
      procedures: await procedureRows(
        ctx,
        round,
        body.procedures.map((code) => ({ code })),
      ),
    };
  }

  await ctx.db.transaction(async (tx) => {
    const now = new Date();
    let caseId: string;
    if (newCase) {
      caseId = newId();
      await tx.insert(surgeryCases).values({
        id: caseId,
        roundId,
        patientId: newCase.patientId,
        caseDate: body.caseDate,
        tableNo: body.tableNo,
        sort: 0,
        plannedStart: null,
        durationMinutes: caseDuration(newCase.procedures.map((p) => p.minutes)),
        durationAdjusted: false,
        adjustReason: null,
        status: 'planned',
        notOperatedReason: null,
        clearedAt: null,
        clearedBy: null,
        createdAt: now,
        updatedAt: now,
      });
      await tx
        .insert(surgeryCaseProcedures)
        .values(newCase.procedures.map((p) => ({ caseId, ...p })));
      const patient = await patientInScope(ctx, newCase.patientId, tx);
      await applyCandidacy(ctx, tx, patient, { status: 'scheduled', roundId });
    } else {
      const row = existing as CaseRow;
      caseId = row.id;
      await tx
        .update(surgeryCases)
        .set({ caseDate: body.caseDate, tableNo: body.tableNo, updatedAt: now })
        .where(eq(surgeryCases.id, caseId));
    }
    const column = (await slotCases(tx, roundId, body.caseDate, body.tableNo))
      .map((row) => row.id)
      .filter((id) => id !== caseId);
    column.splice(Math.min(body.index, column.length), 0, caseId);
    await reflow(tx, round, body.caseDate, body.tableNo, column);
    if (existing && (existing.caseDate !== body.caseDate || existing.tableNo !== body.tableNo)) {
      await reflow(tx, round, existing.caseDate, existing.tableNo);
    }
    await ctx.audit({
      action: 'planning.move',
      entityType: 'surgery_case',
      entityId: caseId,
      before: existing
        ? { caseDate: existing.caseDate, tableNo: existing.tableNo, sort: existing.sort }
        : null,
      after: { caseDate: body.caseDate, tableNo: body.tableNo, index: body.index },
    });
  });
  return planningBoard(request, urls, roundId);
}

export async function updateCase(
  request: FastifyRequest,
  urls: UrlDeps,
  caseId: string,
  body: UpdateCaseBody,
): Promise<SurgeryCase> {
  const ctx = request.ctx;
  const before = await findCase(ctx.db.write, caseId);
  if (!before) throw new AppError({ status: 404, code: 'not_found' });
  const round = await roundInScope(ctx, before.roundId, ctx.db.write);
  const patient = await patientInScope(ctx, before.patientId, ctx.db.write);
  if (body.status === 'planned' && before.status !== 'planned') {
    throw new AppError({
      status: 409,
      code: 'invalid_transition',
      detail: `${before.status} → planned`,
    });
  }
  if (body.status && body.status !== 'planned' && before.status !== 'planned') {
    throw new AppError({
      status: 409,
      code: 'invalid_transition',
      detail: `${before.status} → ${body.status}`,
    });
  }
  if (body.status === 'not_operated') {
    if (!body.notOperatedReason) throw fieldError('/body/notOperatedReason', 'required');
    await assertCode(
      ctx,
      'not_operated_reason',
      body.notOperatedReason,
      round.organizationId,
      '/body/notOperatedReason',
    );
  }

  const oldProcedures: CaseProcedureRow[] =
    (await proceduresOf(ctx.db.write, [caseId])).get(caseId) ?? [];
  const procedures = body.procedures
    ? await procedureRows(ctx, round, body.procedures)
    : oldProcedures.map((p) => ({ procedureCode: p.procedureCode, minutes: p.minutes }));
  const oldBase = caseDuration(oldProcedures.map((p) => p.minutes));
  const currentAdjust = before.durationAdjusted ? before.durationMinutes - oldBase : 0;
  const adjust = body.adjustMinutes ?? currentAdjust;
  const durationMinutes = Math.max(0, caseDuration(procedures.map((p) => p.minutes)) + adjust);
  const after: CaseRow = {
    ...before,
    durationMinutes,
    durationAdjusted: adjust !== 0,
    adjustReason:
      adjust !== 0
        ? body.adjustReason !== undefined
          ? body.adjustReason
          : before.adjustReason
        : null,
    status: body.status ?? before.status,
    notOperatedReason:
      body.status === 'not_operated' ? (body.notOperatedReason ?? null) : before.notOperatedReason,
    updatedAt: new Date(),
  };

  await ctx.db.transaction(async (tx) => {
    if (body.procedures) {
      await tx.delete(surgeryCaseProcedures).where(eq(surgeryCaseProcedures.caseId, caseId));
      await tx.insert(surgeryCaseProcedures).values(procedures.map((p) => ({ caseId, ...p })));
    }
    await tx
      .update(surgeryCases)
      .set({
        durationMinutes: after.durationMinutes,
        durationAdjusted: after.durationAdjusted,
        adjustReason: after.adjustReason,
        status: after.status,
        notOperatedReason: after.notOperatedReason,
        updatedAt: after.updatedAt,
      })
      .where(and(eq(surgeryCases.id, caseId), eq(surgeryCases.roundId, round.id)));
    if (body.status === 'not_operated') {
      // The case leaves the board; the patient goes back to Ready with the coded reason.
      await applyCandidacy(ctx, tx, patient, {
        status: 'ready',
        notes: `not_operated:${body.notOperatedReason ?? ''}`,
        roundId: round.id,
      });
    } else if (body.status === 'done') {
      await applyCandidacy(ctx, tx, patient, { status: 'operated', roundId: round.id });
    }
    await reflow(tx, round, before.caseDate, before.tableNo);
    await ctx.audit({
      action: body.status === 'not_operated' ? 'planning.not_operated' : 'planning.update_case',
      entityType: 'surgery_case',
      entityId: caseId,
      before: {
        ...before,
        procedures: oldProcedures.map((p) => ({ code: p.procedureCode, minutes: p.minutes })),
      },
      after: {
        ...after,
        procedures: procedures.map((p) => ({ code: p.procedureCode, minutes: p.minutes })),
      },
    });
  });
  const fresh = await findCase(ctx.db.write, caseId);
  return caseDto(ctx, urls, round, fresh ?? after, ctx.db.write);
}

export async function dailyPlan(
  request: FastifyRequest,
  urls: UrlDeps,
  roundId: string,
  requested?: string,
): Promise<DailyPlan> {
  const ctx = request.ctx;
  const round = await roundInScope(ctx, roundId);
  const date = requested ?? round.surgeryStartDate;
  const db = ctx.db.read;
  const rows = (await casesOf(db, roundId)).filter(
    (row) => date !== null && row.caseDate === date && row.status !== 'not_operated',
  );
  const patientIds = rows.map((row) => row.patientId);
  const [summaries, procedures, weights, allergies] = await Promise.all([
    summariesOf(ctx, urls, patientIds, await roundCity(db, round)),
    proceduresOf(
      db,
      rows.map((row) => row.id),
    ),
    latestWeights(db, patientIds),
    activeAllergies(db, patientIds),
  ]);
  const tables: DailyPlan['tables'] = [];
  for (let tableNo = 1; tableNo <= round.tablesCount; tableNo += 1) {
    const column = rows.filter((row) => row.tableNo === tableNo).sort((a, b) => a.sort - b.sort);
    const schedule = computeSchedule(column, scheduleOptions(round));
    tables.push({
      tableNo,
      cases: column.flatMap((row, index) => {
        const patient = summaries.get(row.patientId);
        const slot = schedule[index];
        if (!patient || !slot) return [];
        return [
          {
            caseId: row.id,
            start: slot.start,
            end: slot.end,
            patient,
            procedures: (procedures.get(row.id) ?? []).map((p) => p.procedureCode),
            alerts: [
              ...(allergies.get(row.patientId) ?? []).map((substance) => `allergy:${substance}`),
              ...(slot.overrun ? ['overrun'] : []),
            ],
            weight: weights.get(row.patientId) ?? null,
            guardianPhone: patient.guardian?.phone ?? null,
          },
        ];
      }),
    });
  }
  // No surgery days: no plan to print, not even empty tables.
  return { round: await roundDto(db, round), date, tables: date ? tables : [] };
}
