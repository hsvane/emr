/**
 * `organizations`, `organization_links`, `organization_members`, `user_specialties`,
 * `catalog_entries` and `icd10_codes` access (plan/14). Every function takes the `Db` it runs on.
 */
import { and, asc, eq, inArray, isNull, like, or, sql } from 'drizzle-orm';

import { foldForSearch, newId, type Db } from '@mjolnir/db';
import {
  catalogEntries,
  icd10Codes,
  organizationLinks,
  organizationMembers,
  organizations,
  roles,
  userRoles,
  users,
  userSpecialties,
} from '@mjolnir/db/schema/tenant';
import type {
  CatalogEntry,
  CatalogName,
  Icd10Code,
  Organization,
  OrganizationMember,
} from '@mjolnir/schemas';

export type OrganizationRow = typeof organizations.$inferSelect;
export type CatalogRow = typeof catalogEntries.$inferSelect;

export function toOrganization(row: OrganizationRow, linked: string[]): Organization {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    country: row.country,
    cityMunicipalityCode: row.cityMunicipalityCode,
    timezone: row.timezone,
    defaultLocale: row.defaultLocale,
    mrnPrefix: row.mrnPrefix,
    active: row.active,
    linkedOrganizationIds: linked,
  };
}

export async function listOrganizations(
  db: Db,
  ids: readonly string[] | null,
): Promise<OrganizationRow[]> {
  const query = db.select().from(organizations);
  if (ids === null) return query.orderBy(asc(organizations.name));
  if (ids.length === 0) return [];
  return query.where(inArray(organizations.id, [...ids])).orderBy(asc(organizations.name));
}

export async function findOrganization(db: Db, id: string): Promise<OrganizationRow | null> {
  const [row] = await db.select().from(organizations).where(eq(organizations.id, id)).limit(1);
  return row ?? null;
}

export async function findOrganizationByPrefix(
  db: Db,
  prefix: string,
): Promise<OrganizationRow | null> {
  const [row] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.mrnPrefix, prefix))
    .limit(1);
  return row ?? null;
}

export async function insertOrganization(
  db: Db,
  values: Omit<OrganizationRow, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<OrganizationRow> {
  const now = new Date();
  const row: OrganizationRow = { id: newId(), ...values, createdAt: now, updatedAt: now };
  await db.insert(organizations).values(row);
  return row;
}

export async function updateOrganization(
  db: Db,
  id: string,
  values: Partial<Omit<OrganizationRow, 'id' | 'createdAt'>>,
): Promise<void> {
  await db
    .update(organizations)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(organizations.id, id));
}

/** `orgId → linked org ids` (partners of a local org, locals of a partner). */
export async function linksOf(db: Db, ids: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return map;
  const rows = await db
    .select()
    .from(organizationLinks)
    .where(
      or(inArray(organizationLinks.localOrgId, ids), inArray(organizationLinks.partnerOrgId, ids)),
    );
  for (const row of rows) {
    map.get(row.localOrgId)?.push(row.partnerOrgId);
    map.get(row.partnerOrgId)?.push(row.localOrgId);
  }
  return map;
}

/** Replaces the links of `org` (`local` → its partners; `partner` → its locals). */
export async function replaceLinks(
  db: Db,
  org: OrganizationRow,
  otherIds: string[],
): Promise<void> {
  const column =
    org.kind === 'local' ? organizationLinks.localOrgId : organizationLinks.partnerOrgId;
  await db.delete(organizationLinks).where(eq(column, org.id));
  if (otherIds.length === 0) return;
  await db
    .insert(organizationLinks)
    .values(
      otherIds.map((other) =>
        org.kind === 'local'
          ? { localOrgId: org.id, partnerOrgId: other }
          : { localOrgId: other, partnerOrgId: org.id },
      ),
    );
}

export async function listMembers(db: Db, organizationId: string): Promise<OrganizationMember[]> {
  const rows = await db
    .select({ userId: users.id, name: users.name, email: users.email })
    .from(organizationMembers)
    .innerJoin(users, eq(users.id, organizationMembers.userId))
    .where(eq(organizationMembers.organizationId, organizationId))
    .orderBy(asc(users.name));
  const ids = rows.map((row) => row.userId);
  const roleRows = ids.length
    ? await db
        .select({ userId: userRoles.userId, key: roles.key })
        .from(userRoles)
        .innerJoin(roles, eq(roles.id, userRoles.roleId))
        .where(inArray(userRoles.userId, ids))
    : [];
  const specialties = await specialtiesOf(db, ids);
  return rows.map((row) => ({
    ...row,
    roles: roleRows.filter((r) => r.userId === row.userId).map((r) => r.key),
    specialties: specialties.get(row.userId) ?? [],
  }));
}

export async function addMember(db: Db, organizationId: string, userId: string): Promise<boolean> {
  const [existing] = await db
    .select({ userId: organizationMembers.userId })
    .from(organizationMembers)
    .where(
      and(
        eq(organizationMembers.organizationId, organizationId),
        eq(organizationMembers.userId, userId),
      ),
    )
    .limit(1);
  if (existing) return false;
  await db.insert(organizationMembers).values({ organizationId, userId });
  return true;
}

export async function removeMember(db: Db, organizationId: string, userId: string): Promise<void> {
  await db
    .delete(organizationMembers)
    .where(
      and(
        eq(organizationMembers.organizationId, organizationId),
        eq(organizationMembers.userId, userId),
      ),
    );
}

export async function memberOrganizationIds(db: Db, userId: string): Promise<string[]> {
  const rows = await db
    .select({ id: organizationMembers.organizationId })
    .from(organizationMembers)
    .where(eq(organizationMembers.userId, userId));
  return rows.map((row) => row.id);
}

export async function specialtiesOf(db: Db, userIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>(userIds.map((id) => [id, []]));
  if (userIds.length === 0) return map;
  const rows = await db
    .select()
    .from(userSpecialties)
    .where(inArray(userSpecialties.userId, userIds));
  for (const row of rows) map.get(row.userId)?.push(row.specialtyCode);
  for (const list of map.values()) list.sort();
  return map;
}

export async function replaceSpecialties(db: Db, userId: string, codes: string[]): Promise<void> {
  await db.delete(userSpecialties).where(eq(userSpecialties.userId, userId));
  if (codes.length > 0) {
    await db
      .insert(userSpecialties)
      .values(codes.map((specialtyCode) => ({ userId, specialtyCode })));
  }
}

// --- catalogs -------------------------------------------------------------------------------

export function toCatalogEntry(row: CatalogRow): CatalogEntry {
  return {
    id: row.id,
    catalog: row.catalog as CatalogName,
    code: row.code,
    organizationId: row.organizationId,
    labels: row.labels,
    sort: row.sort,
    active: row.active,
    meta: row.meta ?? null,
  };
}

/**
 * Entries of `catalog` for `organizationId`: global rows overridden by the organization's rows
 * with the same code; without an organization, the global rows only.
 */
export async function listCatalog(
  db: Db,
  catalog: string,
  organizationId: string | null,
): Promise<CatalogRow[]> {
  const rows = await db
    .select()
    .from(catalogEntries)
    .where(
      and(
        eq(catalogEntries.catalog, catalog),
        organizationId
          ? or(
              isNull(catalogEntries.organizationId),
              eq(catalogEntries.organizationId, organizationId),
            )
          : isNull(catalogEntries.organizationId),
      ),
    )
    .orderBy(asc(catalogEntries.sort), asc(catalogEntries.code));
  const byCode = new Map<string, CatalogRow>();
  for (const row of rows) {
    const current = byCode.get(row.code);
    if (!current || (current.organizationId === null && row.organizationId !== null)) {
      byCode.set(row.code, row);
    }
  }
  return [...byCode.values()].sort((a, b) => a.sort - b.sort || a.code.localeCompare(b.code));
}

export async function findCatalogEntry(db: Db, id: string): Promise<CatalogRow | null> {
  const [row] = await db.select().from(catalogEntries).where(eq(catalogEntries.id, id)).limit(1);
  return row ?? null;
}

export async function findCatalogCode(
  db: Db,
  catalog: string,
  code: string,
  organizationId: string | null,
): Promise<CatalogRow | null> {
  const [row] = await db
    .select()
    .from(catalogEntries)
    .where(
      and(
        eq(catalogEntries.catalog, catalog),
        eq(catalogEntries.code, code),
        organizationId
          ? eq(catalogEntries.organizationId, organizationId)
          : isNull(catalogEntries.organizationId),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** True when `code` exists (globally or for `organizationId`) and is active. */
export async function catalogHas(
  db: Db,
  catalog: string,
  code: string,
  organizationId: string | null,
): Promise<boolean> {
  const rows = await listCatalog(db, catalog, organizationId);
  return rows.some((row) => row.code === code && row.active);
}

export async function insertCatalogEntry(
  db: Db,
  values: Omit<CatalogRow, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<CatalogRow> {
  const now = new Date();
  const row: CatalogRow = { id: newId(), ...values, createdAt: now, updatedAt: now };
  await db.insert(catalogEntries).values(row);
  return row;
}

export async function updateCatalogEntry(
  db: Db,
  id: string,
  values: Partial<Pick<CatalogRow, 'labels' | 'sort' | 'active' | 'meta'>>,
): Promise<void> {
  await db
    .update(catalogEntries)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(catalogEntries.id, id));
}

// --- ICD-10 ---------------------------------------------------------------------------------

export function toIcd10(row: typeof icd10Codes.$inferSelect): Icd10Code {
  return {
    code: row.code,
    descriptionEn: row.descriptionEn,
    descriptionEs: row.descriptionEs,
    billable: row.billable,
    programSubset: row.programSubset,
  };
}

/**
 * Code prefix, or every word of the query anywhere in the English or Spanish description (any
 * order, accents and case ignored: `labio fisura`, `PALADAR`, `anemia hierro`, `iron`). Ranked:
 * program subset, then the codes whose words all match at a word start ("iron" before
 * "environment"), then by code.
 */
export async function searchIcd10(db: Db, q: string, limit: number): Promise<Icd10Code[]> {
  const term = q.trim();
  if (!term) {
    const rows = await db
      .select()
      .from(icd10Codes)
      .where(eq(icd10Codes.programSubset, true))
      .orderBy(asc(icd10Codes.code))
      .limit(limit);
    return rows.map(toIcd10);
  }
  const codeLike = `${term.toUpperCase().replace(/[%_\s]/g, '')}%`;
  const words = [
    ...new Set(
      foldForSearch(term)
        .split(' ')
        .filter((word) => word.length > 1),
    ),
  ].slice(0, 6);
  const textMatch =
    words.length > 0
      ? and(...words.map((word) => like(icd10Codes.searchText, `%${word}%`)))
      : undefined;
  const wordStart =
    words.length > 0
      ? and(...words.map((word) => like(icd10Codes.searchText, `% ${word}%`)))
      : undefined;
  const rows = await db
    .select()
    .from(icd10Codes)
    .where(or(like(icd10Codes.code, codeLike), textMatch))
    .orderBy(
      sql`case when ${icd10Codes.programSubset} then 0 else 1 end`,
      ...(wordStart ? [sql`case when ${wordStart} then 0 else 1 end`] : []),
      asc(icd10Codes.code),
    )
    .limit(limit);
  return rows.map(toIcd10);
}

/** Description of each code in `locale`; English when the code has no text in that language. */
export async function icd10Descriptions(
  db: Db,
  codes: string[],
  locale: string,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const unique = [...new Set(codes)];
  if (unique.length === 0) return map;
  const spanish = locale.startsWith('es');
  const rows = await db
    .select({
      code: icd10Codes.code,
      en: icd10Codes.descriptionEn,
      es: icd10Codes.descriptionEs,
    })
    .from(icd10Codes)
    .where(inArray(icd10Codes.code, unique));
  for (const row of rows) map.set(row.code, (spanish ? row.es : null) ?? row.en);
  return map;
}

export async function icd10Exists(db: Db, code: string): Promise<boolean> {
  const [row] = await db
    .select({ code: icd10Codes.code })
    .from(icd10Codes)
    .where(eq(icd10Codes.code, code))
    .limit(1);
  return Boolean(row);
}
