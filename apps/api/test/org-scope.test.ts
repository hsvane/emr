/**
 * `lib/org-scope.ts` (plan/14): the organization scope of a member, of a partner member (sees
 * the local organizations linked to the partner) and of nobody; the pure helpers that turn a
 * scope into filters. `orgs.all` is exercised end to end in `emr-patients.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { newId, type Db } from '@mjolnir/db';
import { organizationLinks, organizationMembers, organizations } from '@mjolnir/db/schema/tenant';

import { startTestApp, type TestApp } from './support/app.js';
import { asOwner, inviteAndAccept } from './support/auth.js';
import { inScope, narrowScope, scopeFilter, visibleOrganizationIds } from '../src/lib/org-scope.js';

describe('org scope', () => {
  let t: TestApp;
  let db: Db;
  const local = newId();
  const otherLocal = newId();
  const unlinked = newId();
  const partner = newId();
  let memberId: string;
  let partnerMemberId: string;
  let nobodyId: string;

  beforeAll(async () => {
    t = await startTestApp();
    const owner = await asOwner(t);
    const record = await t.data.tenants.resolve({ slug: 'admin' });
    if (!record) throw new Error('admin tenant missing');
    db = (await t.data.tenants.routerFor(record)).write;
    const org = (id: string, kind: 'local' | 'partner', prefix: string) => ({
      id,
      name: `Org ${prefix}`,
      kind,
      country: kind === 'local' ? 'BO' : 'US',
      timezone: 'America/La_Paz',
      defaultLocale: 'es',
      mrnPrefix: prefix,
      active: true,
    });
    await db
      .insert(organizations)
      .values([
        org(local, 'local', 'LOA'),
        org(otherLocal, 'local', 'LOB'),
        org(unlinked, 'local', 'LOC'),
        org(partner, 'partner', 'PAR'),
      ]);
    await db.insert(organizationLinks).values([
      { partnerOrgId: partner, localOrgId: local },
      { partnerOrgId: partner, localOrgId: otherLocal },
    ]);
    memberId = (
      await inviteAndAccept(t, owner, { email: 'member@example.test', roleKey: 'specialist' })
    ).id;
    partnerMemberId = (
      await inviteAndAccept(t, owner, { email: 'partner@example.test', roleKey: 'partner_team' })
    ).id;
    nobodyId = (
      await inviteAndAccept(t, owner, { email: 'nobody@example.test', roleKey: 'specialist' })
    ).id;
    await db.insert(organizationMembers).values([
      { userId: memberId, organizationId: local },
      { userId: partnerMemberId, organizationId: partner },
    ]);
  }, 300_000);

  afterAll(async () => {
    await t.close();
  });

  it('a member sees only their organization', async () => {
    expect(await visibleOrganizationIds(db, memberId)).toEqual([local]);
  });

  it('a partner member sees the partner and every linked local organization', async () => {
    const ids = await visibleOrganizationIds(db, partnerMemberId);
    expect([...ids].sort()).toEqual([local, otherLocal, partner].sort());
    expect(ids).not.toContain(unlinked);
  });

  it('a user without memberships sees nothing', async () => {
    expect(await visibleOrganizationIds(db, nobodyId)).toEqual([]);
  });

  it('helpers turn a scope into checks and filters', () => {
    const all = { all: true } as const;
    const some = { all: false, ids: [local] } as const;
    const none = { all: false, ids: [] } as const;
    expect(inScope(all, unlinked)).toBe(true);
    expect(inScope(some, local)).toBe(true);
    expect(inScope(some, unlinked)).toBe(false);
    expect(scopeFilter(organizations.id, all)).toBeUndefined();
    expect(scopeFilter(organizations.id, none)).toBeDefined();
    expect(narrowScope(some, undefined)).toBe(some);
    expect(narrowScope(some, local)).toEqual({ all: false, ids: [local] });
    // Asking for an organization outside the scope narrows to nothing, never widens.
    expect(narrowScope(some, unlinked)).toEqual({ all: false, ids: [] });
    expect(narrowScope(all, unlinked)).toEqual({ all: false, ids: [unlinked] });
  });
});
