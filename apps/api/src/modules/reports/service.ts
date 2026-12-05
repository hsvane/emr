/**
 * Program reports (plan/19, product SPEC §19): seen and operated per round, surgery types,
 * Not operated and held with their coded reasons, complications, and patients by candidacy.
 * Everything is restricted to the caller's organization scope; filters narrow it further.
 */
import {
  and,
  count,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import type { Db } from '@mjolnir/db';
import {
  candidacyEvents,
  operativeNotes,
  patients,
  screeningVisits,
  surgeryCaseProcedures,
  surgeryCases,
  surgeryRounds,
} from '@mjolnir/db/schema/tenant';
import type { ProgramReport, ReportQuery } from '@mjolnir/schemas';

import type { RequestContext } from '../../lib/context.js';
import { narrowScope, orgScope, scopeFilter, type OrgScope } from '../../lib/org-scope.js';
import { displayName } from '../patients/repository.js';
import { roundInScope } from '../rounds/service.js';

const grouped = (rows: { code: string | null; n: number | string }[]) =>
  rows
    .filter((row) => row.code !== null)
    .map((row) => ({ code: row.code as string, count: Number(row.n) }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));

async function roundIdsFor(
  ctx: RequestContext,
  scope: OrgScope,
  query: ReportQuery,
): Promise<string[]> {
  if (query.roundId) return [(await roundInScope(ctx, query.roundId)).id];
  // The date of a round: its first surgery day, or its screening day when it has no surgery.
  const roundDate = sql<string>`coalesce(${surgeryRounds.surgeryStartDate}, ${surgeryRounds.screeningDate})`;
  const conditions: (SQL | undefined)[] = [
    scope.all
      ? undefined
      : or(
          scopeFilter(surgeryRounds.organizationId, scope),
          scopeFilter(surgeryRounds.partnerOrgId, scope),
        ),
    query.from ? gte(roundDate, query.from) : undefined,
    query.to ? lte(roundDate, query.to) : undefined,
  ];
  const rows = await ctx.db.read
    .select({ id: surgeryRounds.id })
    .from(surgeryRounds)
    .where(and(...conditions));
  return rows.map((row) => row.id);
}

export async function programReport(
  ctx: RequestContext,
  query: ReportQuery,
): Promise<ProgramReport> {
  const db: Db = ctx.db.read;
  const scope = narrowScope(await orgScope(ctx), query.organizationId);
  const roundIds = await roundIdsFor(ctx, scope, query);
  const inRounds = roundIds.length > 0;
  const roundCases = inRounds ? inArray(surgeryCases.roundId, roundIds) : sql`1 = 0`;
  const caseFilter = (status: 'done' | 'not_operated') =>
    and(roundCases, eq(surgeryCases.status, status));

  const [seen] = inRounds
    ? await db
        .select({ n: count() })
        .from(screeningVisits)
        .where(inArray(screeningVisits.roundId, roundIds))
    : [{ n: 0 }];
  const [operated] = await db.select({ n: count() }).from(surgeryCases).where(caseFilter('done'));
  const [notOperated] = await db
    .select({ n: count() })
    .from(surgeryCases)
    .where(caseFilter('not_operated'));
  const byProcedure = await db
    .select({ code: surgeryCaseProcedures.procedureCode, n: count() })
    .from(surgeryCaseProcedures)
    .innerJoin(surgeryCases, eq(surgeryCases.id, surgeryCaseProcedures.caseId))
    .where(caseFilter('done'))
    .groupBy(surgeryCaseProcedures.procedureCode);
  const notOperatedByReason = await db
    .select({ code: surgeryCases.notOperatedReason, n: count() })
    .from(surgeryCases)
    .where(caseFilter('not_operated'))
    .groupBy(surgeryCases.notOperatedReason);
  const holdsByReason = await db
    .select({ code: candidacyEvents.holdReasonCode, n: count() })
    .from(candidacyEvents)
    .where(
      and(
        eq(candidacyEvents.status, 'on_hold'),
        scopeFilter(candidacyEvents.organizationId, scope),
        query.roundId ? eq(candidacyEvents.roundId, query.roundId) : undefined,
        query.from
          ? gte(candidacyEvents.changedAt, new Date(`${query.from}T00:00:00Z`))
          : undefined,
        query.to ? lte(candidacyEvents.changedAt, new Date(`${query.to}T23:59:59Z`)) : undefined,
      ),
    )
    .groupBy(candidacyEvents.holdReasonCode);
  const complications = await db
    .select({
      caseId: operativeNotes.caseId,
      text: operativeNotes.complications,
      givenNames: patients.givenNames,
      family: patients.family,
    })
    .from(operativeNotes)
    .innerJoin(surgeryCases, eq(surgeryCases.id, operativeNotes.caseId))
    .innerJoin(patients, eq(patients.id, surgeryCases.patientId))
    .where(and(roundCases, isNotNull(operativeNotes.complications)));
  const byStatus = await db
    .select({ status: patients.candidacyStatus, n: count() })
    .from(patients)
    .where(and(isNull(patients.deletedAt), scopeFilter(patients.organizationId, scope)))
    .groupBy(patients.candidacyStatus);

  return {
    seen: Number(seen?.n ?? 0),
    operated: Number(operated?.n ?? 0),
    notOperated: Number(notOperated?.n ?? 0),
    byProcedure: grouped(byProcedure),
    holdsByReason: grouped(holdsByReason),
    notOperatedByReason: grouped(notOperatedByReason),
    complications: complications
      .filter((row) => (row.text ?? '').trim() !== '')
      .map((row) => ({
        caseId: row.caseId,
        patientName: displayName(row),
        text: row.text as string,
      })),
    byStatus: byStatus.map((row) => ({ status: row.status, count: Number(row.n) })),
  };
}
