/**
 * Post-op, follow-up and protocols (plan/17, product SPEC §8, §12): operative note, optional
 * PACU notes, one-button "cleared for discharge" that creates the follow-up next steps of the
 * organization's rules, group review days, and ACPA protocol suggestions (never auto-created).
 */
import { and, asc, eq, gte, inArray, isNull, or } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';

import type { MjolnirConfig } from '@mjolnir/config';
import { newId, type Db } from '@mjolnir/db';
import {
  followupRules,
  operativeNotes,
  pacuNotes,
  patientConditions,
  protocolSteps,
  reviewDayPatients,
  reviewDays,
  surgeryCaseProcedures,
  surgeryCases,
  users,
} from '@mjolnir/db/schema/tenant';
import {
  ageOn,
  protocolState,
  type FollowupRule,
  type FollowupRulesBody,
  type OperativeNoteBody,
  type PacuNoteBody,
  type PatientProtocol,
  type PostopCase,
  type ProtocolBody,
  type ProtocolStep,
  type ReviewDay,
  type ReviewDayBody,
  type ReviewDayPatientsBody,
  type ReviewDayQuery,
  type UpdateReviewDayBody,
} from '@mjolnir/schemas';

import type { RequestContext } from '../../lib/context.js';
import { assertOrgInScope, narrowScope, orgScope, scopeFilter } from '../../lib/org-scope.js';
import { AppError } from '../../lib/problem.js';
import { iso } from '../../lib/schemas.js';
import type { UrlDeps } from '../files/service.js';
import { actorId, assertSpecialtyWrite, patientInScope, today } from '../patients/access.js';
import {
  addNextStep,
  applyCandidacy,
  assertCode,
  fieldError,
  summariesOf,
} from '../patients/service.js';
import { caseDto } from '../rounds/planning.js';
import { casesOf, findCase, type CaseRow } from '../rounds/repository.js';
import { roundInScope } from '../rounds/service.js';
import { detectSourceLocale } from '../translations/hooks.js';

export interface PostopDeps {
  config: MjolnirConfig;
  urls: UrlDeps;
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

async function userNames(db: Db, ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const rows = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(inArray(users.id, unique));
  return new Map(rows.map((row) => [row.id, row.name]));
}

/** The case `id` with its round in scope; 404 otherwise. */
async function caseInScope(ctx: RequestContext, id: string, db: Db = ctx.db.read) {
  const row = await findCase(db, id);
  if (!row) throw new AppError({ status: 404, code: 'not_found' });
  const round = await roundInScope(ctx, row.roundId, db);
  return { row, round };
}

async function postopDtos(
  ctx: RequestContext,
  deps: PostopDeps,
  round: Awaited<ReturnType<typeof roundInScope>>,
  rows: CaseRow[],
  db: Db = ctx.db.read,
): Promise<PostopCase[]> {
  const ids = rows.map((row) => row.id);
  if (ids.length === 0) return [];
  const [opNotes, pacu] = await Promise.all([
    db.select().from(operativeNotes).where(inArray(operativeNotes.caseId, ids)),
    db
      .select()
      .from(pacuNotes)
      .where(inArray(pacuNotes.caseId, ids))
      .orderBy(asc(pacuNotes.createdAt)),
  ]);
  const names = await userNames(db, [
    ...opNotes.map((n) => n.surgeonId),
    ...pacu.map((n) => n.authorId),
    ...rows.map((r) => r.clearedBy),
  ]);
  const out: PostopCase[] = [];
  for (const row of rows) {
    const op = opNotes.find((note) => note.caseId === row.id);
    out.push({
      case: await caseDto(ctx, deps.urls, round, row, db),
      operativeNote: op
        ? {
            id: op.id,
            surgeonName: op.surgeonId ? (names.get(op.surgeonId) ?? null) : null,
            procedurePerformed: op.procedurePerformed,
            findings: op.findings,
            complications: op.complications,
            createdAt: iso(op.createdAt),
          }
        : null,
      pacuNotes: pacu
        .filter((note) => note.caseId === row.id)
        .map((note) => ({
          id: note.id,
          authorName: note.authorId ? (names.get(note.authorId) ?? null) : null,
          body: note.body ?? '',
          createdAt: iso(note.createdAt),
        })),
      clearedByName: row.clearedBy ? (names.get(row.clearedBy) ?? null) : null,
    });
  }
  return out;
}

export async function roundPostop(
  request: FastifyRequest,
  deps: PostopDeps,
  roundId: string,
): Promise<PostopCase[]> {
  const ctx = request.ctx;
  const round = await roundInScope(ctx, roundId);
  const rows = (await casesOf(ctx.db.read, roundId)).filter((row) => row.status !== 'not_operated');
  return postopDtos(ctx, deps, round, rows);
}

async function onePostop(
  ctx: RequestContext,
  deps: PostopDeps,
  caseId: string,
): Promise<PostopCase> {
  const { row, round } = await caseInScope(ctx, caseId, ctx.db.write);
  const [dto] = await postopDtos(ctx, deps, round, [row], ctx.db.write);
  return dto as PostopCase;
}

/**
 * The surgeon's note (one per case, replaced on save). It belongs to the Surgery tab, so the
 * author needs the `surgery` specialty; a planned case becomes Done (candidacy `operated`).
 */
export async function saveOperativeNote(
  request: FastifyRequest,
  deps: PostopDeps,
  caseId: string,
  body: OperativeNoteBody,
): Promise<PostopCase> {
  const ctx = request.ctx;
  const { row } = await caseInScope(ctx, caseId, ctx.db.write);
  if (row.status === 'not_operated') {
    throw new AppError({ status: 409, code: 'invalid_transition', detail: 'not_operated → done' });
  }
  await assertSpecialtyWrite(ctx, 'surgery');
  const patient = await patientInScope(ctx, row.patientId, ctx.db.write);
  const locale = body.findings
    ? (await detectSourceLocale(ctx, deps.config, body.findings)).locale
    : null;
  const [before] = await ctx.db.write
    .select()
    .from(operativeNotes)
    .where(eq(operativeNotes.caseId, caseId));
  const now = new Date();
  const values = {
    surgeonId: actorId(ctx),
    procedurePerformed: body.procedurePerformed,
    findings: body.findings ?? null,
    findingsLocale: locale,
    complications: body.complications ?? null,
    updatedAt: now,
  };
  await ctx.db.transaction(async (tx) => {
    const id = before?.id ?? newId();
    if (before) await tx.update(operativeNotes).set(values).where(eq(operativeNotes.id, before.id));
    else await tx.insert(operativeNotes).values({ id, caseId, ...values, createdAt: now });
    if (row.status === 'planned') {
      await tx
        .update(surgeryCases)
        .set({ status: 'done', updatedAt: now })
        .where(eq(surgeryCases.id, caseId));
      await applyCandidacy(ctx, tx, patient, { status: 'operated', roundId: row.roundId });
    }
    await ctx.audit({
      action: before ? 'postop.operative_note_update' : 'postop.operative_note_create',
      entityType: 'operative_note',
      entityId: id,
      before: before ?? null,
      after: { caseId, ...values },
    });
  });
  return onePostop(ctx, deps, caseId);
}

export async function addPacuNote(
  request: FastifyRequest,
  deps: PostopDeps,
  caseId: string,
  body: PacuNoteBody,
): Promise<PostopCase> {
  const ctx = request.ctx;
  const { row } = await caseInScope(ctx, caseId, ctx.db.write);
  if (row.status === 'not_operated')
    throw new AppError({ status: 409, code: 'conflict', detail: 'case not operated' });
  const { locale } = await detectSourceLocale(ctx, deps.config, body.body);
  const note = {
    id: newId(),
    caseId,
    authorId: actorId(ctx),
    body: body.body,
    bodyLocale: locale,
    createdAt: new Date(),
  };
  await ctx.db.transaction(async (tx) => {
    await tx.insert(pacuNotes).values(note);
    await ctx.audit({
      action: 'postop.pacu_note',
      entityType: 'pacu_note',
      entityId: note.id,
      after: note,
    });
  });
  return onePostop(ctx, deps, caseId);
}

/**
 * "Cleared for discharge": one button, date and who (product SPEC §12). Creates one next step
 * per active follow-up rule of the round's organization that matches the case's procedures (or
 * has no procedure), due on the discharge date plus the rule's offset.
 */
export async function discharge(
  request: FastifyRequest,
  deps: PostopDeps,
  caseId: string,
): Promise<PostopCase> {
  const ctx = request.ctx;
  const { row, round } = await caseInScope(ctx, caseId, ctx.db.write);
  if (row.status !== 'done') {
    throw new AppError({
      status: 409,
      code: 'invalid_transition',
      detail: `${row.status} → discharged`,
    });
  }
  if (row.clearedAt) return onePostop(ctx, deps, caseId);
  const patient = await patientInScope(ctx, row.patientId, ctx.db.write);
  const procedures = (
    await ctx.db.write
      .select({ code: surgeryCaseProcedures.procedureCode })
      .from(surgeryCaseProcedures)
      .where(eq(surgeryCaseProcedures.caseId, caseId))
  ).map((p) => p.code);
  const rules = await ctx.db.write
    .select()
    .from(followupRules)
    .where(
      and(
        eq(followupRules.organizationId, round.organizationId),
        eq(followupRules.active, true),
        procedures.length > 0
          ? or(
              isNull(followupRules.procedureCode),
              inArray(followupRules.procedureCode, procedures),
            )
          : isNull(followupRules.procedureCode),
      ),
    )
    .orderBy(asc(followupRules.offsetDays));
  const now = new Date();
  const on = now.toISOString().slice(0, 10);
  const locale = patient.preferredLocale ?? 'en';
  await ctx.db.transaction(async (tx) => {
    await tx
      .update(surgeryCases)
      .set({ clearedAt: now, clearedBy: actorId(ctx), updatedAt: now })
      .where(eq(surgeryCases.id, caseId));
    for (const rule of rules) {
      await addNextStep(
        ctx,
        tx,
        patient,
        {
          what:
            rule.labels[locale] ??
            rule.labels.en ??
            Object.values(rule.labels)[0] ??
            rule.specialtyCode,
          specialtyCode: rule.specialtyCode,
          dueDate: addDays(on, rule.offsetDays),
        },
        'discharge',
      );
    }
    await ctx.audit({
      action: 'postop.discharge',
      entityType: 'surgery_case',
      entityId: caseId,
      after: { clearedAt: iso(now), followups: rules.map((rule) => rule.id) },
    });
  });
  return onePostop(ctx, deps, caseId);
}

// --- review days ----------------------------------------------------------------------------

type ReviewDayRow = typeof reviewDays.$inferSelect;

async function reviewDayDtos(
  ctx: RequestContext,
  deps: PostopDeps,
  rows: ReviewDayRow[],
  db: Db = ctx.db.read,
): Promise<ReviewDay[]> {
  const ids = rows.map((row) => row.id);
  const links = ids.length
    ? await db.select().from(reviewDayPatients).where(inArray(reviewDayPatients.reviewDayId, ids))
    : [];
  const summaries = await summariesOf(
    ctx,
    deps.urls,
    links.map((link) => link.patientId),
  );
  const names = await userNames(
    db,
    rows.map((row) => row.doctorUserId),
  );
  return rows.map((row) => ({
    id: row.id,
    organizationId: row.organizationId,
    date: row.date,
    time: row.time,
    place: row.place,
    doctorUserId: row.doctorUserId,
    doctorName: row.doctorUserId ? (names.get(row.doctorUserId) ?? null) : null,
    notes: row.notes,
    patients: links
      .filter((link) => link.reviewDayId === row.id)
      .flatMap((link) => {
        const summary = summaries.get(link.patientId);
        return summary ? [summary] : [];
      }),
  }));
}

async function reviewDayInScope(
  ctx: RequestContext,
  id: string,
  db: Db = ctx.db.read,
): Promise<ReviewDayRow> {
  const [row] = await db.select().from(reviewDays).where(eq(reviewDays.id, id)).limit(1);
  if (!row) throw new AppError({ status: 404, code: 'not_found' });
  await assertOrgInScope(ctx, row.organizationId);
  return row;
}

export async function listReviewDays(
  request: FastifyRequest,
  deps: PostopDeps,
  query: ReviewDayQuery,
): Promise<ReviewDay[]> {
  const ctx = request.ctx;
  const scope = narrowScope(await orgScope(ctx), query.organizationId);
  const rows = await ctx.db.read
    .select()
    .from(reviewDays)
    .where(
      and(
        scopeFilter(reviewDays.organizationId, scope),
        gte(reviewDays.date, query.from ?? today()),
      ),
    )
    .orderBy(asc(reviewDays.date), asc(reviewDays.id))
    .limit(200);
  return reviewDayDtos(ctx, deps, rows);
}

async function replacePatients(
  ctx: RequestContext,
  tx: Db,
  day: ReviewDayRow,
  patientIds: string[],
): Promise<void> {
  const unique = [...new Set(patientIds)];
  for (const patientId of unique) {
    const patient = await patientInScope(ctx, patientId, tx);
    if (patient.organizationId !== day.organizationId)
      throw fieldError('/body/patientIds', 'invalid', patientId);
  }
  await tx.delete(reviewDayPatients).where(eq(reviewDayPatients.reviewDayId, day.id));
  if (unique.length > 0) {
    await tx
      .insert(reviewDayPatients)
      .values(unique.map((patientId) => ({ reviewDayId: day.id, patientId, notifiedAt: null })));
  }
}

export async function createReviewDay(
  request: FastifyRequest,
  deps: PostopDeps,
  body: ReviewDayBody,
): Promise<ReviewDay> {
  const ctx = request.ctx;
  await assertOrgInScope(ctx, body.organizationId);
  const row: ReviewDayRow = {
    id: newId(),
    organizationId: body.organizationId,
    date: body.date,
    time: body.time ?? null,
    place: body.place,
    doctorUserId: body.doctorUserId ?? null,
    notes: body.notes ?? null,
    createdAt: new Date(),
  };
  await ctx.db.transaction(async (tx) => {
    await tx.insert(reviewDays).values(row);
    if (body.patientIds) await replacePatients(ctx, tx, row, body.patientIds);
    await ctx.audit({
      action: 'review_days.create',
      entityType: 'review_day',
      entityId: row.id,
      after: { ...row, patientIds: body.patientIds ?? [] },
    });
  });
  const [dto] = await reviewDayDtos(ctx, deps, [row], ctx.db.write);
  return dto as ReviewDay;
}

export async function updateReviewDay(
  request: FastifyRequest,
  deps: PostopDeps,
  id: string,
  body: UpdateReviewDayBody,
): Promise<ReviewDay> {
  const ctx = request.ctx;
  const before = await reviewDayInScope(ctx, id, ctx.db.write);
  const patch = Object.fromEntries(
    Object.entries(body).filter(([, value]) => value !== undefined),
  ) as Partial<ReviewDayRow>;
  const after = { ...before, ...patch };
  await ctx.db.transaction(async (tx) => {
    await tx.update(reviewDays).set(patch).where(eq(reviewDays.id, id));
    await ctx.audit({
      action: 'review_days.update',
      entityType: 'review_day',
      entityId: id,
      before,
      after,
    });
  });
  const [dto] = await reviewDayDtos(ctx, deps, [after], ctx.db.write);
  return dto as ReviewDay;
}

export async function putReviewDayPatients(
  request: FastifyRequest,
  deps: PostopDeps,
  id: string,
  body: ReviewDayPatientsBody,
): Promise<ReviewDay> {
  const ctx = request.ctx;
  const day = await reviewDayInScope(ctx, id, ctx.db.write);
  await ctx.db.transaction(async (tx) => {
    await replacePatients(ctx, tx, day, body.patientIds);
    await ctx.audit({
      action: 'review_days.patients',
      entityType: 'review_day',
      entityId: id,
      after: { patientIds: body.patientIds },
    });
  });
  const [dto] = await reviewDayDtos(ctx, deps, [day], ctx.db.write);
  return dto as ReviewDay;
}

// --- follow-up rules ------------------------------------------------------------------------

function toRule(row: typeof followupRules.$inferSelect): FollowupRule {
  return {
    id: row.id,
    organizationId: row.organizationId,
    procedureCode: row.procedureCode,
    offsetDays: row.offsetDays,
    labels: row.labels,
    specialtyCode: row.specialtyCode,
    active: row.active,
  };
}

async function rulesOf(db: Db, organizationId: string): Promise<FollowupRule[]> {
  const rows = await db
    .select()
    .from(followupRules)
    .where(eq(followupRules.organizationId, organizationId))
    .orderBy(asc(followupRules.offsetDays), asc(followupRules.id));
  return rows.map(toRule);
}

export async function listRules(
  request: FastifyRequest,
  organizationId: string | undefined,
): Promise<FollowupRule[]> {
  const ctx = request.ctx;
  if (!organizationId) throw fieldError('/querystring/organizationId', 'required');
  await assertOrgInScope(ctx, organizationId);
  return rulesOf(ctx.db.read, organizationId);
}

export async function putRules(
  request: FastifyRequest,
  body: FollowupRulesBody,
): Promise<FollowupRule[]> {
  const ctx = request.ctx;
  await assertOrgInScope(ctx, body.organizationId);
  for (const [index, rule] of body.rules.entries()) {
    await assertCode(
      ctx,
      'specialty',
      rule.specialtyCode,
      body.organizationId,
      `/body/rules/${index}/specialtyCode`,
    );
    if (rule.procedureCode) {
      await assertCode(
        ctx,
        'procedure',
        rule.procedureCode,
        body.organizationId,
        `/body/rules/${index}/procedureCode`,
      );
    }
  }
  const before = await rulesOf(ctx.db.write, body.organizationId);
  await ctx.db.transaction(async (tx) => {
    await tx.delete(followupRules).where(eq(followupRules.organizationId, body.organizationId));
    if (body.rules.length > 0) {
      await tx.insert(followupRules).values(
        body.rules.map((rule) => ({
          id: newId(),
          organizationId: body.organizationId,
          procedureCode: rule.procedureCode ?? null,
          offsetDays: rule.offsetDays,
          labels: rule.labels,
          specialtyCode: rule.specialtyCode,
          active: rule.active ?? true,
          createdAt: new Date(),
        })),
      );
    }
    await ctx.audit({
      action: 'followup_rules.replace',
      entityType: 'organization',
      entityId: body.organizationId,
      before,
      after: body.rules,
    });
  });
  return rulesOf(ctx.db.write, body.organizationId);
}

// --- protocols ------------------------------------------------------------------------------

type StepRow = typeof protocolSteps.$inferSelect;

function toStep(row: StepRow): ProtocolStep {
  return {
    id: row.id,
    organizationId: row.organizationId,
    cleftType: row.cleftType,
    stepCode: row.stepCode,
    labels: row.labels,
    specialtyCode: row.specialtyCode,
    ageFromMonths: row.ageFromMonths,
    ageToMonths: row.ageToMonths,
    procedureCode: row.procedureCode,
    sort: row.sort,
    active: row.active,
  };
}

/** The organization's own protocol if it has one, else the ACPA default (global rows). */
async function protocolOf(db: Db, organizationId: string | null): Promise<StepRow[]> {
  if (organizationId) {
    const own = await db
      .select()
      .from(protocolSteps)
      .where(eq(protocolSteps.organizationId, organizationId))
      .orderBy(asc(protocolSteps.sort));
    if (own.length > 0) return own;
  }
  return db
    .select()
    .from(protocolSteps)
    .where(isNull(protocolSteps.organizationId))
    .orderBy(asc(protocolSteps.sort));
}

export async function listProtocol(
  request: FastifyRequest,
  organizationId: string | undefined,
): Promise<ProtocolStep[]> {
  const ctx = request.ctx;
  if (organizationId) await assertOrgInScope(ctx, organizationId);
  return (await protocolOf(ctx.db.read, organizationId ?? null)).map(toStep);
}

export async function putProtocol(
  request: FastifyRequest,
  body: ProtocolBody,
): Promise<ProtocolStep[]> {
  const ctx = request.ctx;
  await assertOrgInScope(ctx, body.organizationId);
  for (const [index, step] of body.steps.entries()) {
    if (step.ageToMonths < step.ageFromMonths)
      throw fieldError(`/body/steps/${index}/ageToMonths`, 'invalid');
    await assertCode(
      ctx,
      'specialty',
      step.specialtyCode,
      body.organizationId,
      `/body/steps/${index}/specialtyCode`,
    );
    if (step.procedureCode) {
      await assertCode(
        ctx,
        'procedure',
        step.procedureCode,
        body.organizationId,
        `/body/steps/${index}/procedureCode`,
      );
    }
  }
  const before = (await protocolOf(ctx.db.write, body.organizationId)).map(toStep);
  await ctx.db.transaction(async (tx) => {
    await tx.delete(protocolSteps).where(eq(protocolSteps.organizationId, body.organizationId));
    if (body.steps.length > 0) {
      await tx.insert(protocolSteps).values(
        body.steps.map((step, index) => ({
          id: newId(),
          organizationId: body.organizationId,
          cleftType: step.cleftType,
          stepCode: step.stepCode,
          labels: step.labels,
          specialtyCode: step.specialtyCode,
          ageFromMonths: step.ageFromMonths,
          ageToMonths: step.ageToMonths,
          procedureCode: step.procedureCode ?? null,
          sort: index,
          active: step.active ?? true,
        })),
      );
    }
    await ctx.audit({
      action: 'protocols.replace',
      entityType: 'organization',
      entityId: body.organizationId,
      before,
      after: body.steps,
    });
  });
  return (await protocolOf(ctx.db.write, body.organizationId)).map(toStep);
}

/**
 * The treatment path of one patient: steps of the protocol that apply to the cleft diagnosis
 * (`cleft_type` is an ICD-10 prefix or `any`), each `done` when a case with its procedure was
 * operated, else placed by age (`due`, `upcoming` within 60 days, `overdue`, `future`).
 */
export async function patientProtocol(
  request: FastifyRequest,
  patientId: string,
): Promise<PatientProtocol> {
  const ctx = request.ctx;
  const patient = await patientInScope(ctx, patientId);
  const db = ctx.db.read;
  const [cleft] = await db
    .select({ code: patientConditions.icd10Code })
    .from(patientConditions)
    .where(
      and(eq(patientConditions.patientId, patientId), eq(patientConditions.isCleftDiagnosis, true)),
    )
    .limit(1);
  const operated = await db
    .select({ code: surgeryCaseProcedures.procedureCode })
    .from(surgeryCaseProcedures)
    .innerJoin(surgeryCases, eq(surgeryCases.id, surgeryCaseProcedures.caseId))
    .where(and(eq(surgeryCases.patientId, patientId), eq(surgeryCases.status, 'done')));
  const done = new Set(operated.map((row) => row.code));
  const age = ageOn(patient.birthDate, today());
  const ageMonths = age.totalMonths;
  const steps = (await protocolOf(db, patient.organizationId)).filter(
    (step) =>
      step.active && (step.cleftType === 'any' || (cleft?.code ?? '').startsWith(step.cleftType)),
  );
  return {
    ageMonths,
    steps: steps.map((step) => {
      // Procedure steps match any variant (`cheiloplasty_unilateral` covers `cheiloplasty`).
      const family = step.procedureCode?.split('_')[0];
      const isDone =
        step.procedureCode !== null &&
        [...done].some(
          (code) => code === step.procedureCode || (family && code.startsWith(family)),
        );
      return { step: toStep(step), state: isDone ? 'done' : protocolState(step, ageMonths) };
    }),
  };
}
