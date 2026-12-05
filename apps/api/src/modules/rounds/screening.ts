/**
 * Screening day (plan/16, product SPEC §10): candidates arrive (or walk in), move through the
 * round's stations, and finish Approved (candidacy `ready`) or On hold (coded reason + next step,
 * the Stage 15 rule through `applyCandidacy`).
 *
 * The Screening section (plan/16 "Screening section") adds QR cards: each patient of the round
 * carries a pre-printed card whose code is linked to their visit for this round only (the card
 * is reused in later rounds). Saving a station's data "covers" it and moves the patient on.
 */
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';

import { newId, type Db } from '@mjolnir/db';
import { screeningStationEvents, screeningVisits } from '@mjolnir/db/schema/tenant';
import {
  normalizeCardCode,
  type AdvanceBody,
  type ArriveBody,
  type CardBody,
  type CoverBody,
  type StationStateBody,
  type ScreeningBoard,
  type ScreeningCard,
  type ScreeningEntry,
} from '@mjolnir/schemas';

import {
  candidatesOf,
  coveredStations,
  findVisit,
  findVisitByCard,
  findVisitOf,
  finishOpenEvent,
  stationsOf,
  stationsWithData,
  toStation,
  visitedStations,
  visitsOf,
  type RoundRow,
  type VisitRow,
} from './repository.js';
import { addCandidate, roundCity, roundDto, roundInScope, specialtyCodes } from './service.js';
import type { RequestContext } from '../../lib/context.js';
import { AppError } from '../../lib/problem.js';
import { iso } from '../../lib/schemas.js';
import type { UrlDeps } from '../files/service.js';
import { actorId, patientInScope } from '../patients/access.js';
import { applyCandidacy, fieldError, summariesOf } from '../patients/service.js';

/**
 * Covered stations of each visit: a finished station event, or data of the station's chart
 * section saved for the patient in this round (`stationsWithData`).
 */
async function coverageOf(
  db: Db,
  round: RoundRow,
  visits: readonly VisitRow[],
): Promise<Map<string, string[]>> {
  const [events, rows, specialties] = await Promise.all([
    coveredStations(
      db,
      visits.map((visit) => visit.id),
    ),
    stationsOf(db, [round.id]),
    specialtyCodes(db, round.organizationId),
  ]);
  const stations = (rows.get(round.id) ?? []).map((row) => toStation(row, specialties));
  const withData = await stationsWithData(db, round.id, visits, stations);
  const out = new Map<string, string[]>();
  for (const visit of visits) {
    out.set(visit.id, [
      ...new Set([...(events.get(visit.id) ?? []), ...(withData.get(visit.id) ?? [])]),
    ]);
  }
  return out;
}

/** Cards of the given visits (or of one candidate without a visit yet). */
async function cardsOf(
  ctx: RequestContext,
  urls: UrlDeps,
  round: RoundRow,
  rows: { patientId: string; visit: VisitRow | undefined; source: 'preloaded' | 'walk_in' }[],
  db: Db,
): Promise<Map<string, ScreeningCard>> {
  const visits = rows.flatMap((row) => (row.visit ? [row.visit] : []));
  const visitIds = visits.map((visit) => visit.id);
  const [summaries, visited, covered] = await Promise.all([
    summariesOf(
      ctx,
      urls,
      rows.map((row) => row.patientId),
      await roundCity(db, round),
    ),
    visitedStations(db, visitIds),
    coverageOf(db, round, visits),
  ]);
  const out = new Map<string, ScreeningCard>();
  for (const { patientId, visit, source } of rows) {
    const patient = summaries.get(patientId);
    if (!patient) continue;
    out.set(patientId, {
      visitId: visit?.id ?? null,
      patient,
      stationCode: visit?.currentStationCode ?? null,
      result: visit?.result ?? null,
      source,
      arrivedAt: visit ? iso(visit.arrivedAt) : null,
      visitedStations: visit ? (visited.get(visit.id) ?? []) : [],
      coveredStations: visit ? (covered.get(visit.id) ?? []) : [],
      cardCode: visit?.cardCode ?? null,
    });
  }
  return out;
}

export async function board(
  request: FastifyRequest,
  urls: UrlDeps,
  roundId: string,
): Promise<ScreeningBoard> {
  const ctx = request.ctx;
  const round = await roundInScope(ctx, roundId);
  const db = ctx.db.read;
  const [candidates, visits, stations] = await Promise.all([
    candidatesOf(db, roundId),
    visitsOf(db, roundId),
    stationsOf(db, [roundId]),
  ]);
  const visitOf = new Map(visits.map((visit) => [visit.patientId, visit]));
  const cards = await cardsOf(
    ctx,
    urls,
    round,
    candidates.map((row) => ({
      patientId: row.patientId,
      visit: visitOf.get(row.patientId),
      source: row.source,
    })),
    db,
  );
  const cardOf = (patientId: string): ScreeningCard[] => {
    const card = cards.get(patientId);
    return card ? [card] : [];
  };

  const active = (stations.get(roundId) ?? []).filter((station) => station.active);
  const inProgress = visits.filter((visit) => visit.result === null);
  return {
    round: await roundDto(db, round),
    notArrived: candidates
      .filter((row) => !visitOf.has(row.patientId))
      .flatMap((row) => cardOf(row.patientId)),
    columns: active.map((station) => ({
      stationCode: station.code,
      cards: inProgress
        .filter((visit) => visit.currentStationCode === station.code)
        .flatMap((visit) => cardOf(visit.patientId)),
    })),
    done: visits
      .filter((visit) => visit.result !== null)
      .flatMap((visit) => cardOf(visit.patientId)),
  };
}

/** One patient of the round, as the Screening section shows it after a scan. */
async function entry(
  ctx: RequestContext,
  urls: UrlDeps,
  round: RoundRow,
  patientId: string,
  db: Db,
): Promise<ScreeningEntry> {
  const visit = (await findVisitOf(db, round.id, patientId)) ?? undefined;
  const source =
    (await candidatesOf(db, round.id)).find((row) => row.patientId === patientId)?.source ??
    'walk_in';
  const card = (await cardsOf(ctx, urls, round, [{ patientId, visit, source }], db)).get(patientId);
  if (!card) throw new AppError({ status: 404, code: 'not_found' });
  return { round: await roundDto(db, round), card };
}

/** The patient of a round holding a QR card; 404 `card_not_found` for a free card. */
export async function byCard(
  request: FastifyRequest,
  urls: UrlDeps,
  roundId: string,
  rawCode: string,
): Promise<ScreeningEntry> {
  const ctx = request.ctx;
  const round = await roundInScope(ctx, roundId);
  const visit = await findVisitByCard(ctx.db.read, roundId, normalizeCardCode(rawCode));
  if (!visit) throw new AppError({ status: 404, code: 'card_not_found' });
  await patientInScope(ctx, visit.patientId);
  return entry(ctx, urls, round, visit.patientId, ctx.db.read);
}

/** A patient of the round (Screening section, opened from the dashboard). */
export async function patientEntry(
  request: FastifyRequest,
  urls: UrlDeps,
  roundId: string,
  patientId: string,
): Promise<ScreeningEntry> {
  const ctx = request.ctx;
  const round = await roundInScope(ctx, roundId);
  await patientInScope(ctx, patientId);
  return entry(ctx, urls, round, patientId, ctx.db.read);
}

/** 409 `card_in_use` unless the card is free in this round (or already held by `visitId`). */
async function assertCardFree(
  db: Db,
  roundId: string,
  cardCode: string,
  visitId: string | null,
): Promise<void> {
  const holder = await findVisitByCard(db, roundId, cardCode);
  if (holder && holder.id !== visitId) {
    throw new AppError({ status: 409, code: 'card_in_use', detail: cardCode });
  }
}

/**
 * A candidate arrives (or a registered patient walks in): the visit starts at the first station.
 * With `cardCode` the QR card is linked to the visit (also for a patient already arrived).
 */
export async function arrive(
  request: FastifyRequest,
  urls: UrlDeps,
  roundId: string,
  body: ArriveBody,
): Promise<ScreeningBoard> {
  const ctx = request.ctx;
  const round = await roundInScope(ctx, roundId, ctx.db.write);
  await patientInScope(ctx, body.patientId, ctx.db.write);
  const cardCode = body.cardCode ? normalizeCardCode(body.cardCode) : null;
  const existing = await findVisitOf(ctx.db.write, roundId, body.patientId);
  if (cardCode) await assertCardFree(ctx.db.write, roundId, cardCode, existing?.id ?? null);
  if (existing) {
    if (cardCode && existing.cardCode !== cardCode) {
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(screeningVisits)
          .set({ cardCode })
          .where(eq(screeningVisits.id, existing.id));
        await ctx.audit({
          action: 'screening.card',
          entityType: 'screening_visit',
          entityId: existing.id,
          before: { cardCode: existing.cardCode },
          after: { cardCode },
        });
      });
    }
    return board(request, urls, roundId);
  }
  const first = ((await stationsOf(ctx.db.write, [roundId])).get(roundId) ?? []).find(
    (station) => station.active,
  );
  if (!first) throw new AppError({ status: 409, code: 'conflict', detail: 'no active stations' });
  await ctx.db.transaction(async (tx) => {
    const walkIn = await addCandidate(tx, roundId, body.patientId, 'walk_in');
    const now = new Date();
    const visitId = newId();
    await tx.insert(screeningVisits).values({
      id: visitId,
      roundId,
      patientId: body.patientId,
      currentStationCode: first.code,
      result: null,
      arrivedAt: now,
      finishedAt: null,
      cardCode,
    });
    await tx.insert(screeningStationEvents).values({
      id: newId(),
      visitId,
      stationCode: first.code,
      userId: actorId(ctx),
      startedAt: now,
      finishedAt: null,
      notes: null,
    });
    await ctx.audit({
      action: 'screening.arrive',
      entityType: 'screening_visit',
      entityId: visitId,
      after: {
        roundId: round.id,
        patientId: body.patientId,
        walkIn,
        station: first.code,
        cardCode,
      },
    });
  });
  return board(request, urls, roundId);
}

/** Supervisor: link another card to a visit, or unlink it (`null`). */
export async function setCard(
  request: FastifyRequest,
  urls: UrlDeps,
  visitId: string,
  body: CardBody,
): Promise<ScreeningEntry> {
  const ctx = request.ctx;
  const visit = await findVisit(ctx.db.write, visitId);
  if (!visit) throw new AppError({ status: 404, code: 'not_found' });
  const round = await roundInScope(ctx, visit.roundId, ctx.db.write);
  await patientInScope(ctx, visit.patientId, ctx.db.write);
  const cardCode = body.cardCode ? normalizeCardCode(body.cardCode) : null;
  if (cardCode) await assertCardFree(ctx.db.write, visit.roundId, cardCode, visit.id);
  await ctx.db.transaction(async (tx) => {
    await tx.update(screeningVisits).set({ cardCode }).where(eq(screeningVisits.id, visitId));
    await ctx.audit({
      action: 'screening.card',
      entityType: 'screening_visit',
      entityId: visitId,
      before: { cardCode: visit.cardCode },
      after: { cardCode },
    });
  });
  return entry(ctx, urls, round, visit.patientId, ctx.db.write);
}

/**
 * The Supervisor corrects a station of a patient: covered (as if its data were saved, without
 * moving the patient) or pending again (its finished events are removed; the audit entry keeps
 * them). The patient's current station is left alone.
 */
export async function setStationState(
  request: FastifyRequest,
  urls: UrlDeps,
  visitId: string,
  body: StationStateBody,
): Promise<ScreeningEntry> {
  const ctx = request.ctx;
  const visit = await findVisit(ctx.db.write, visitId);
  if (!visit) throw new AppError({ status: 404, code: 'not_found' });
  const round = await roundInScope(ctx, visit.roundId, ctx.db.write);
  await patientInScope(ctx, visit.patientId, ctx.db.write);
  const stations = (await stationsOf(ctx.db.write, [visit.roundId])).get(visit.roundId) ?? [];
  if (!stations.some((station) => station.code === body.stationCode)) {
    throw fieldError('/body/stationCode', 'unknown_code', body.stationCode);
  }
  const wasCovered = ((await coveredStations(ctx.db.write, [visitId])).get(visitId) ?? []).includes(
    body.stationCode,
  );
  if (wasCovered !== body.covered) {
    await ctx.db.transaction(async (tx) => {
      const now = new Date();
      const ofStation = and(
        eq(screeningStationEvents.visitId, visitId),
        eq(screeningStationEvents.stationCode, body.stationCode),
      );
      if (body.covered) {
        const [open] = await tx
          .select({ id: screeningStationEvents.id })
          .from(screeningStationEvents)
          .where(and(ofStation, isNull(screeningStationEvents.finishedAt)))
          .limit(1);
        if (open) {
          await tx
            .update(screeningStationEvents)
            .set({ finishedAt: now, userId: actorId(ctx) })
            .where(eq(screeningStationEvents.id, open.id));
        } else {
          await tx.insert(screeningStationEvents).values({
            id: newId(),
            visitId,
            stationCode: body.stationCode,
            userId: actorId(ctx),
            startedAt: now,
            finishedAt: now,
            notes: null,
          });
        }
      } else {
        const removed = await tx
          .select()
          .from(screeningStationEvents)
          .where(and(ofStation, isNotNull(screeningStationEvents.finishedAt)));
        await tx
          .delete(screeningStationEvents)
          .where(and(ofStation, isNotNull(screeningStationEvents.finishedAt)));
        await ctx.audit({
          action: 'screening.station_events.delete',
          entityType: 'screening_visit',
          entityId: visitId,
          before: { events: removed },
        });
      }
      await ctx.audit({
        action: 'screening.station_state',
        entityType: 'screening_visit',
        entityId: visitId,
        before: { station: body.stationCode, covered: wasCovered },
        after: { station: body.stationCode, covered: body.covered },
      });
    });
  }
  return entry(ctx, urls, round, visit.patientId, ctx.db.write);
}

/**
 * The station's data was saved: the station is covered (its event finished, or a finished event
 * recorded when the patient came out of order). If the patient was at that station, they move to
 * the next active station not covered yet; when every station is covered they stay where they
 * are, waiting for the Supervisor's Approve or Hold.
 */
export async function cover(
  request: FastifyRequest,
  urls: UrlDeps,
  visitId: string,
  body: CoverBody,
): Promise<ScreeningEntry> {
  const ctx = request.ctx;
  const visit = await findVisit(ctx.db.write, visitId);
  if (!visit) throw new AppError({ status: 404, code: 'not_found' });
  const round = await roundInScope(ctx, visit.roundId, ctx.db.write);
  await patientInScope(ctx, visit.patientId, ctx.db.write);
  const active = (
    (await stationsOf(ctx.db.write, [visit.roundId])).get(visit.roundId) ?? []
  ).filter((station) => station.active);
  if (!active.some((station) => station.code === body.stationCode)) {
    throw fieldError('/body/stationCode', 'unknown_code', body.stationCode);
  }
  const covered = new Set((await coverageOf(ctx.db.write, round, [visit])).get(visitId) ?? []);
  covered.add(body.stationCode);
  const atStation = visit.currentStationCode === body.stationCode;
  const next =
    // A result does not end data collection: the patient still walks the uncovered stations.
    atStation || visit.currentStationCode === null
      ? active.find((station) => !covered.has(station.code))
      : undefined;

  await ctx.db.transaction(async (tx) => {
    const now = new Date();
    const userId = actorId(ctx);
    const [open] = await tx
      .select({ id: screeningStationEvents.id })
      .from(screeningStationEvents)
      .where(
        and(
          eq(screeningStationEvents.visitId, visitId),
          eq(screeningStationEvents.stationCode, body.stationCode),
          isNull(screeningStationEvents.finishedAt),
        ),
      )
      .limit(1);
    if (open) {
      await tx
        .update(screeningStationEvents)
        .set({ finishedAt: now, userId })
        .where(eq(screeningStationEvents.id, open.id));
    } else {
      await tx.insert(screeningStationEvents).values({
        id: newId(),
        visitId,
        stationCode: body.stationCode,
        userId,
        startedAt: now,
        finishedAt: now,
        notes: null,
      });
    }
    if (next) {
      await finishOpenEvent(tx, visitId, now, null);
      await tx
        .update(screeningVisits)
        .set({ currentStationCode: next.code })
        .where(eq(screeningVisits.id, visitId));
      await tx.insert(screeningStationEvents).values({
        id: newId(),
        visitId,
        stationCode: next.code,
        userId,
        startedAt: now,
        finishedAt: null,
        notes: null,
      });
    }
    await ctx.audit({
      action: 'screening.cover',
      entityType: 'screening_visit',
      entityId: visitId,
      before: { station: visit.currentStationCode },
      after: { covered: body.stationCode, station: next?.code ?? visit.currentStationCode },
    });
  });
  return entry(ctx, urls, round, visit.patientId, ctx.db.write);
}

/**
 * Moves a visit to another station, or finishes it with a result. Approve → candidacy `ready`;
 * Hold → `on_hold` with a coded reason and a next step (refused otherwise, like the chart).
 */
export async function advance(
  request: FastifyRequest,
  urls: UrlDeps,
  visitId: string,
  body: AdvanceBody,
): Promise<ScreeningBoard> {
  const ctx = request.ctx;
  const visit = await findVisit(ctx.db.write, visitId);
  if (!visit) throw new AppError({ status: 404, code: 'not_found' });
  await roundInScope(ctx, visit.roundId, ctx.db.write);
  const patient = await patientInScope(ctx, visit.patientId, ctx.db.write);
  if (!body.toStation && !body.result) throw fieldError('/body/toStation', 'required');
  if (visit.result !== null && !body.toStation) {
    throw new AppError({ status: 409, code: 'conflict', detail: 'visit already finished' });
  }
  if (body.toStation) {
    const stations = (await stationsOf(ctx.db.write, [visit.roundId])).get(visit.roundId) ?? [];
    if (!stations.some((station) => station.active && station.code === body.toStation)) {
      throw fieldError('/body/toStation', 'unknown_code', body.toStation);
    }
  }
  await ctx.db.transaction(async (tx) => {
    const now = new Date();
    await finishOpenEvent(tx, visitId, now, body.notes ?? null);
    if (body.toStation) {
      await tx
        .update(screeningVisits)
        .set({ currentStationCode: body.toStation, result: null, finishedAt: null })
        .where(eq(screeningVisits.id, visitId));
      await tx.insert(screeningStationEvents).values({
        id: newId(),
        visitId,
        stationCode: body.toStation,
        userId: actorId(ctx),
        startedAt: now,
        finishedAt: null,
        notes: null,
      });
    }
    if (body.result) {
      await applyCandidacy(ctx, tx, patient, {
        status: body.result === 'approved' ? 'ready' : 'on_hold',
        ...(body.holdReasonCode ? { holdReasonCode: body.holdReasonCode } : {}),
        ...(body.nextStep ? { nextStep: body.nextStep } : {}),
        ...(body.notes ? { notes: body.notes } : {}),
        roundId: visit.roundId,
      });
      await tx
        .update(screeningVisits)
        .set({ result: body.result, finishedAt: now })
        .where(eq(screeningVisits.id, visitId));
    }
    await ctx.audit({
      action: 'screening.advance',
      entityType: 'screening_visit',
      entityId: visitId,
      before: { station: visit.currentStationCode, result: visit.result },
      after: { station: body.toStation ?? visit.currentStationCode, result: body.result ?? null },
    });
  });
  return board(request, urls, visit.roundId);
}
