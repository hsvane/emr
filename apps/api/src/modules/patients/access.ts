/**
 * Access rules shared by the clinical modules (plan/15): a patient is reachable only inside the
 * caller's org scope (else 404), clinical writes need the target specialty among the author's
 * `user_specialties`, and file ids attached to a chart must be live files of this tenant.
 */
import { and, eq, isNull } from 'drizzle-orm';

import type { Db } from '@mjolnir/db';
import { patients, userSpecialties } from '@mjolnir/db/schema/tenant';

import type { RequestContext } from '../../lib/context.js';
import { inScope, orgScope } from '../../lib/org-scope.js';
import { AppError } from '../../lib/problem.js';
import { findLiveFilesByIds } from '../files/repository.js';
import { signRow, type UrlDeps } from '../files/service.js';

export type PatientRow = typeof patients.$inferSelect;

/** The live patient `id` if its organization is in scope; 404 otherwise. */
export async function patientInScope(
  ctx: RequestContext,
  id: string,
  db: Db = ctx.db.read,
): Promise<PatientRow> {
  const [row] = await db
    .select()
    .from(patients)
    .where(and(eq(patients.id, id), isNull(patients.deletedAt)))
    .limit(1);
  if (!row || !inScope(await orgScope(ctx), row.organizationId)) {
    throw new AppError({ status: 404, code: 'not_found' });
  }
  return row;
}

const specialtyMemo = new WeakMap<RequestContext, Promise<string[]>>();

/** Specialty codes of the caller (empty for API keys and impersonation). */
export function callerSpecialties(ctx: RequestContext): Promise<string[]> {
  let pending = specialtyMemo.get(ctx);
  if (!pending) {
    const principal = ctx.principal;
    pending =
      principal.kind === 'user'
        ? ctx.db.read
            .select({ code: userSpecialties.specialtyCode })
            .from(userSpecialties)
            .where(eq(userSpecialties.userId, principal.id))
            .then((rows) => rows.map((row) => row.code))
        : Promise.resolve([]);
    specialtyMemo.set(ctx, pending);
  }
  return pending;
}

/**
 * Everyone sees every chart tab; only the specialists of a tab edit it (product SPEC §3).
 * Needs `clinical.write` and the specialty; organization admins are not exempt.
 */
export async function assertSpecialtyWrite(
  ctx: RequestContext,
  specialtyCode: string,
): Promise<void> {
  ctx.require('clinical.write');
  if (!(await callerSpecialties(ctx)).includes(specialtyCode)) {
    throw new AppError({ status: 403, code: 'specialty_forbidden', detail: specialtyCode });
  }
}

export function actorId(ctx: RequestContext): string | null {
  return ctx.principal.kind === 'user' ? ctx.principal.id : null;
}

export interface SignedFile {
  url: string;
  mime: string;
  size: number;
  name: string;
}

/** Signed inline URLs of live files by id; unknown or deleted ids are simply absent. */
export async function signFiles(
  ctx: RequestContext,
  deps: UrlDeps,
  ids: (string | null | undefined)[],
): Promise<Map<string, SignedFile>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const rows = await findLiveFilesByIds(ctx.db.read, unique);
  const map = new Map<string, SignedFile>();
  await Promise.all(
    rows.map(async (row) =>
      map.set(row.id, {
        url: (await signRow(ctx, deps, row, 'inline')).url,
        mime: row.mime,
        size: row.size,
        name: row.originalName,
      }),
    ),
  );
  return map;
}

/** 422 unless `fileId` is a live file of this tenant. */
export async function assertFile(ctx: RequestContext, fileId: string, path: string): Promise<void> {
  const [row] = await findLiveFilesByIds(ctx.db.read, [fileId]);
  if (!row) {
    throw new AppError({
      status: 422,
      code: 'validation_failed',
      errors: [{ path, code: 'unknown_file', message: fileId }],
    });
  }
}

/** Today in UTC as `YYYY-MM-DD`. */
export function today(): string {
  return new Date().toISOString().slice(0, 10);
}
