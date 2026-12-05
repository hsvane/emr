/**
 * Organizations, membership, specialties, catalogs and ICD-10 (plan/14). Organization reads are
 * limited to the caller's org scope; writes need `organizations.manage` and an org in scope
 * (or `orgs.all` to create one).
 */
import type { FastifyRequest } from 'fastify';

import {
  CATALOGS,
  type CatalogEntry,
  type CatalogEntryBody,
  type EmrMe,
  type Icd10Code,
  type Organization,
  type OrganizationBody,
  type OrganizationMember,
  type UpdateCatalogEntryBody,
  type UpdateOrganizationBody,
} from '@mjolnir/schemas';

import {
  addMember,
  findCatalogCode,
  findCatalogEntry,
  findOrganization,
  findOrganizationByPrefix,
  insertCatalogEntry,
  insertOrganization,
  linksOf,
  listCatalog,
  listMembers,
  listOrganizations,
  memberOrganizationIds,
  removeMember,
  replaceLinks,
  replaceSpecialties,
  searchIcd10,
  specialtiesOf,
  toCatalogEntry,
  toOrganization,
  updateCatalogEntry,
  updateOrganization,
} from './repository.js';
import type { RequestContext } from '../../lib/context.js';
import { assertOrgInScope, orgScope } from '../../lib/org-scope.js';
import { AppError } from '../../lib/problem.js';
import { findUserById } from '../auth/repository.js';

async function organizationsOf(ctx: RequestContext, ids: string[] | null): Promise<Organization[]> {
  const rows = await listOrganizations(ctx.db.read, ids);
  const links = await linksOf(
    ctx.db.read,
    rows.map((row) => row.id),
  );
  return rows.map((row) => toOrganization(row, links.get(row.id) ?? []));
}

export async function me(request: FastifyRequest): Promise<EmrMe> {
  const ctx = request.ctx;
  const scope = await orgScope(ctx);
  const userId = ctx.principal.kind === 'user' ? ctx.principal.id : null;
  const members = new Set(userId ? await memberOrganizationIds(ctx.db.read, userId) : []);
  const rows = await listOrganizations(ctx.db.read, scope.all ? null : [...scope.ids]);
  const specialties = userId
    ? ((await specialtiesOf(ctx.db.read, [userId])).get(userId) ?? [])
    : [];
  return {
    organizations: rows
      .filter((row) => row.active)
      .map((row) => ({ id: row.id, name: row.name, kind: row.kind, member: members.has(row.id) })),
    specialties,
    orgsAll: scope.all,
  };
}

export async function list(request: FastifyRequest): Promise<Organization[]> {
  const scope = await orgScope(request.ctx);
  return organizationsOf(request.ctx, scope.all ? null : [...scope.ids]);
}

async function getOne(ctx: RequestContext, id: string): Promise<Organization> {
  await assertOrgInScope(ctx, id);
  const [org] = await organizationsOf(ctx, [id]);
  if (!org) throw new AppError({ status: 404, code: 'not_found' });
  return org;
}

export async function get(request: FastifyRequest, id: string): Promise<Organization> {
  return getOne(request.ctx, id);
}

export async function create(
  request: FastifyRequest,
  body: OrganizationBody,
): Promise<Organization> {
  const ctx = request.ctx;
  // A new organization starts outside everyone's scope, so only `orgs.all` may create one.
  ctx.require('orgs.all');
  if (await findOrganizationByPrefix(ctx.db.write, body.mrnPrefix)) {
    throw new AppError({ status: 409, code: 'conflict', detail: 'mrnPrefix already used' });
  }
  return ctx.db.transaction(async (tx) => {
    const row = await insertOrganization(tx, {
      name: body.name,
      kind: body.kind,
      country: body.country,
      cityMunicipalityCode: body.cityMunicipalityCode ?? null,
      timezone: body.timezone,
      defaultLocale: body.defaultLocale,
      mrnPrefix: body.mrnPrefix,
      active: body.active ?? true,
    });
    const org = toOrganization(row, []);
    await ctx.audit({
      action: 'organizations.create',
      entityType: 'organization',
      entityId: row.id,
      after: org,
    });
    return org;
  });
}

export async function update(
  request: FastifyRequest,
  id: string,
  body: UpdateOrganizationBody,
): Promise<Organization> {
  const ctx = request.ctx;
  const before = await getOne(ctx, id);
  if (
    body.kind !== undefined &&
    body.kind !== before.kind &&
    before.linkedOrganizationIds.length > 0
  ) {
    throw new AppError({
      status: 409,
      code: 'conflict',
      detail: 'remove the links before changing kind',
    });
  }
  if (body.mrnPrefix && body.mrnPrefix !== before.mrnPrefix) {
    throw new AppError({ status: 409, code: 'conflict', detail: 'mrnPrefix cannot change' });
  }
  await ctx.db.transaction(async (tx) => {
    await updateOrganization(tx, id, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.kind !== undefined ? { kind: body.kind } : {}),
      ...(body.country !== undefined ? { country: body.country } : {}),
      ...(body.cityMunicipalityCode !== undefined
        ? { cityMunicipalityCode: body.cityMunicipalityCode }
        : {}),
      ...(body.timezone !== undefined ? { timezone: body.timezone } : {}),
      ...(body.defaultLocale !== undefined ? { defaultLocale: body.defaultLocale } : {}),
      ...(body.active !== undefined ? { active: body.active } : {}),
    });
    const row = await findOrganization(tx, id);
    await ctx.audit({
      action: 'organizations.update',
      entityType: 'organization',
      entityId: id,
      before,
      after: row,
    });
  });
  return getOne(ctx, id);
}

export async function setLinks(
  request: FastifyRequest,
  id: string,
  organizationIds: string[],
): Promise<Organization> {
  const ctx = request.ctx;
  // Linking grants a partner read access to a local org's patients: system-wide decision.
  ctx.require('orgs.all');
  const before = await getOne(ctx, id);
  const org = await findOrganization(ctx.db.read, id);
  if (!org) throw new AppError({ status: 404, code: 'not_found' });
  const unique = [...new Set(organizationIds)].filter((other) => other !== id);
  for (const other of unique) {
    const row = await findOrganization(ctx.db.read, other);
    if (!row || row.kind === org.kind) {
      throw new AppError({
        status: 422,
        code: 'invalid_link',
        detail: 'a link joins one local and one partner organization',
      });
    }
  }
  await ctx.db.transaction(async (tx) => {
    await replaceLinks(tx, org, unique);
    await ctx.audit({
      action: 'organizations.links',
      entityType: 'organization',
      entityId: id,
      before: before.linkedOrganizationIds,
      after: unique,
    });
  });
  return getOne(ctx, id);
}

export async function members(request: FastifyRequest, id: string): Promise<OrganizationMember[]> {
  await assertOrgInScope(request.ctx, id);
  return listMembers(request.ctx.db.read, id);
}

export async function putMember(
  request: FastifyRequest,
  id: string,
  userId: string,
): Promise<void> {
  const ctx = request.ctx;
  await assertOrgInScope(ctx, id);
  if (!(await findUserById(ctx.db.read, userId)))
    throw new AppError({ status: 404, code: 'not_found' });
  await ctx.db.transaction(async (tx) => {
    if (await addMember(tx, id, userId)) {
      await ctx.audit({
        action: 'organizations.member_add',
        entityType: 'organization',
        entityId: id,
        after: { userId },
      });
    }
  });
}

export async function deleteMember(
  request: FastifyRequest,
  id: string,
  userId: string,
): Promise<void> {
  const ctx = request.ctx;
  await assertOrgInScope(ctx, id);
  await ctx.db.transaction(async (tx) => {
    await removeMember(tx, id, userId);
    await ctx.audit({
      action: 'organizations.member_remove',
      entityType: 'organization',
      entityId: id,
      before: { userId },
    });
  });
}

export async function getSpecialties(request: FastifyRequest, userId: string): Promise<string[]> {
  if (!(await findUserById(request.ctx.db.read, userId)))
    throw new AppError({ status: 404, code: 'not_found' });
  return (await specialtiesOf(request.ctx.db.read, [userId])).get(userId) ?? [];
}

export async function setSpecialties(
  request: FastifyRequest,
  userId: string,
  codes: string[],
): Promise<string[]> {
  const ctx = request.ctx;
  if (!(await findUserById(ctx.db.read, userId)))
    throw new AppError({ status: 404, code: 'not_found' });
  const known = new Set((await listCatalog(ctx.db.read, 'specialty', null)).map((row) => row.code));
  const unique = [...new Set(codes)].sort();
  const unknown = unique.filter((code) => !known.has(code));
  if (unknown.length > 0) {
    throw new AppError({
      status: 422,
      code: 'validation_failed',
      errors: unknown.map((code) => ({
        path: '/body/specialties',
        code: 'unknown_code',
        message: code,
      })),
    });
  }
  const before = (await specialtiesOf(ctx.db.read, [userId])).get(userId) ?? [];
  await ctx.db.transaction(async (tx) => {
    await replaceSpecialties(tx, userId, unique);
    await ctx.audit({
      action: 'users.specialties',
      entityType: 'user',
      entityId: userId,
      before,
      after: unique,
    });
  });
  return unique;
}

// --- catalogs -------------------------------------------------------------------------------

function assertCatalog(catalog: string): void {
  if (!(CATALOGS as readonly string[]).includes(catalog)) {
    throw new AppError({ status: 404, code: 'not_found', detail: `catalog ${catalog}` });
  }
}

export async function catalog(
  request: FastifyRequest,
  name: string,
  organizationId: string | undefined,
): Promise<CatalogEntry[]> {
  assertCatalog(name);
  if (organizationId) await assertOrgInScope(request.ctx, organizationId);
  return (await listCatalog(request.ctx.db.read, name, organizationId ?? null)).map(toCatalogEntry);
}

export async function createEntry(
  request: FastifyRequest,
  name: string,
  body: CatalogEntryBody,
): Promise<CatalogEntry> {
  const ctx = request.ctx;
  assertCatalog(name);
  const organizationId = body.organizationId ?? null;
  // Global rows belong to the whole deployment.
  if (organizationId) await assertOrgInScope(ctx, organizationId);
  else ctx.require('orgs.all');
  if (!body.labels.en) {
    throw new AppError({
      status: 422,
      code: 'validation_failed',
      errors: [{ path: '/body/labels/en', code: 'required', message: 'en' }],
    });
  }
  if (await findCatalogCode(ctx.db.write, name, body.code, organizationId)) {
    throw new AppError({ status: 409, code: 'conflict', detail: `${name}:${body.code}` });
  }
  return ctx.db.transaction(async (tx) => {
    const row = await insertCatalogEntry(tx, {
      catalog: name,
      code: body.code,
      organizationId,
      labels: body.labels,
      sort: body.sort ?? 0,
      active: body.active ?? true,
      meta: body.meta ?? null,
    });
    const entry = toCatalogEntry(row);
    await ctx.audit({
      action: 'catalogs.create',
      entityType: 'catalog_entry',
      entityId: row.id,
      after: entry,
    });
    return entry;
  });
}

export async function updateEntry(
  request: FastifyRequest,
  name: string,
  id: string,
  body: UpdateCatalogEntryBody,
): Promise<CatalogEntry> {
  const ctx = request.ctx;
  assertCatalog(name);
  const row = await findCatalogEntry(ctx.db.read, id);
  if (!row || row.catalog !== name) throw new AppError({ status: 404, code: 'not_found' });
  if (row.organizationId) await assertOrgInScope(ctx, row.organizationId);
  else ctx.require('orgs.all');
  const before = toCatalogEntry(row);
  return ctx.db.transaction(async (tx) => {
    await updateCatalogEntry(tx, id, {
      ...(body.labels !== undefined ? { labels: body.labels } : {}),
      ...(body.sort !== undefined ? { sort: body.sort } : {}),
      ...(body.active !== undefined ? { active: body.active } : {}),
      ...(body.meta !== undefined ? { meta: body.meta } : {}),
    });
    const after = toCatalogEntry((await findCatalogEntry(tx, id)) ?? row);
    await ctx.audit({
      action: 'catalogs.update',
      entityType: 'catalog_entry',
      entityId: id,
      before,
      after,
    });
    return after;
  });
}

export async function icd10(
  request: FastifyRequest,
  q: string | undefined,
  limit: number,
): Promise<Icd10Code[]> {
  return searchIcd10(request.ctx.db.read, q ?? '', limit);
}
