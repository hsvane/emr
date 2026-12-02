/**
 * Organization scope (plan/14, CLAUDE.md product rules): which organizations' clinical data the
 * caller may touch. Member organizations, plus the local organizations linked to every partner
 * organization the caller belongs to; `orgs.all` reaches every organization. Every clinical
 * repository query filters by it — the panel's organization selector is only a convenience.
 */
import { eq, inArray, sql, type Column, type SQL } from 'drizzle-orm';

import type { Db } from '@mjolnir/db';
import { organizationLinks, organizationMembers, organizations } from '@mjolnir/db/schema/tenant';

import type { RequestContext } from './context.js';
import { AppError } from './problem.js';

export type OrgScope = { all: true } | { all: false; ids: readonly string[] };

const memo = new WeakMap<RequestContext, Promise<OrgScope>>();

/** Organizations visible to `userId`: memberships ∪ local orgs linked to member partner orgs. */
export async function visibleOrganizationIds(db: Db, userId: string): Promise<string[]> {
  const member = await db
    .select({ id: organizationMembers.organizationId, kind: organizations.kind })
    .from(organizationMembers)
    .innerJoin(organizations, eq(organizations.id, organizationMembers.organizationId))
    .where(eq(organizationMembers.userId, userId));
  const ids = new Set(member.map((row) => row.id));
  const partnerIds = member.filter((row) => row.kind === 'partner').map((row) => row.id);
  if (partnerIds.length > 0) {
    const linked = await db
      .select({ id: organizationLinks.localOrgId })
      .from(organizationLinks)
      .where(inArray(organizationLinks.partnerOrgId, partnerIds));
    for (const row of linked) ids.add(row.id);
  }
  return [...ids];
}

/** The caller's scope, computed once per request. */
export function orgScope(ctx: RequestContext): Promise<OrgScope> {
  let pending = memo.get(ctx);
  if (!pending) {
    pending = (async (): Promise<OrgScope> => {
      if (ctx.can('orgs.all')) return { all: true };
      if (ctx.principal.kind !== 'user') return { all: false, ids: [] };
      return { all: false, ids: await visibleOrganizationIds(ctx.db.read, ctx.principal.id) };
    })();
    memo.set(ctx, pending);
  }
  return pending;
}

export function inScope(scope: OrgScope, organizationId: string): boolean {
  return scope.all || scope.ids.includes(organizationId);
}

/**
 * 404 (not 403) when the organization is outside the scope, so ids of other organizations are
 * indistinguishable from ids that do not exist.
 */
export async function assertOrgInScope(ctx: RequestContext, organizationId: string): Promise<void> {
  if (!inScope(await orgScope(ctx), organizationId)) {
    throw new AppError({ status: 404, code: 'not_found' });
  }
  // `orgs.all` puts every id in scope, including ids of no organization at all.
  const [row] = await ctx.db.read
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);
  if (!row) throw new AppError({ status: 404, code: 'not_found' });
}

/** `WHERE` fragment restricting `column` (an `organization_id`) to the scope; `undefined` = all. */
export function scopeFilter(column: Column, scope: OrgScope): SQL | undefined {
  if (scope.all) return undefined;
  if (scope.ids.length === 0) return sql`1 = 0`;
  return inArray(column, [...scope.ids]);
}

/** Narrows the scope to one requested organization (the panel's selector), checking it first. */
export function narrowScope(scope: OrgScope, organizationId: string | undefined): OrgScope {
  if (!organizationId) return scope;
  if (!inScope(scope, organizationId)) return { all: false, ids: [] };
  return { all: false, ids: [organizationId] };
}
