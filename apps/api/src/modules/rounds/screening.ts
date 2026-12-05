/**
 * Screening day (plan/16, product SPEC §10): candidates arrive (or walk in), move through the
 * round's stations, and finish Approved (candidacy `ready`) or On hold (coded reason + next step,
 * the Stage 15 rule through `applyCandidacy`).
 */
import { eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';

import { newId } from '@mjolnir/db';
import { screeningStationEvents, screeningVisits } from '@mjolnir/db/schema/tenant';
import type { AdvanceBody, ArriveBody, ScreeningBoard, ScreeningCard } from '@mjolnir/schemas';

import {
  candidatesOf,
  findVisit,
  findVisitOf,
  finishOpenEvent,
  stationsOf,
  visitedStations,
  visitsOf,
  type VisitRow,
} from './repository.js';
import { addCandidate, roundCity, roundDto, roundInScope } from './service.js';
import { AppError } from '../../lib/problem.js';
import { iso } from '../../lib/schemas.js';
import type { UrlDeps } from '../files/service.js';
import { actorId, patientInScope } from '../patients/access.js';
import { applyCandidacy, fieldError, summariesOf } from '../patients/service.js';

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
  const summaries = await summariesOf(
    ctx,
    urls,
    candidates.map((row) => row.patientId),
    await roundCity(db, round),
  );
  const visited = await visitedStations(
    db,
    visits.map((visit) => visit.id),
  );
  const sourceOf = new Map(candidates.map((row) => [row.patientId, row.source]));
  const visitOf = new Map(visits.map((visit) => [visit.patientId, visit]));

  const card = (patientId: string, visit: VisitRow | undefined): ScreeningCard | null => {
    const patient = summaries.get(patientId);
    if (!patient) return null;
    return {
      visitId: visit?.id ?? null,
      patient,
      stationCode: visit?.currentStationCode ?? null,
      result: visit?.result ?? null,
      source: sourceOf.get(patientId) ?? 'walk_in',
      arrivedAt: visit ? iso(visit.arrivedAt) : null,
      visitedStations: visit ? (visited.get(visit.id) ?? []) : [],
    };
  };
  const present = (value: ScreeningCard | null): value is ScreeningCard => value !== null;

  const active = (stations.get(roundId) ?? []).filter((station) => station.active);
  const inProgress = visits.filter((visit) => visit.result === null);
  return {
    round: await roundDto(db, round),
    notArrived: candidates
      .filter((row) => !visitOf.has(row.patientId))
      .map((row) => card(row.patientId, undefined))
      .filter(present),
    columns: active.map((station) => ({
      stationCode: station.code,
      cards: inProgress
        .filter((visit) => visit.currentStationCode === station.code)
        .map((visit) => card(visit.patientId, visit))
        .filter(present),
    })),
    done: visits
      .filter((visit) => visit.result !== null)
      .map((visit) => card(visit.patientId, visit))
      .filter(present),
  };
}

/** A candidate arrives (or a registered patient walks in): the visit starts at the first station. */
export async function arrive(
  request: FastifyRequest,
  urls: UrlDeps,
  roundId: string,
  body: ArriveBody,
): Promise<ScreeningBoard> {
  const ctx = request.ctx;
  const round = await roundInScope(ctx, roundId, ctx.db.write);
  await patientInScope(ctx, body.patientId, ctx.db.write);
  const first = ((await stationsOf(ctx.db.write, [roundId])).get(roundId) ?? []).find(
    (station) => station.active,
  );
  if (!first) throw new AppError({ status: 409, code: 'conflict', detail: 'no active stations' });
  if (!(await findVisitOf(ctx.db.write, roundId, body.patientId))) {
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
        after: { roundId: round.id, patientId: body.patientId, walkIn, station: first.code },
      });
    });
  }
  return board(request, urls, roundId);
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
