/**
 * Cleft Care EMR foundation (plan/14): organizations as rows, partner links, membership,
 * per-user specialties, translated reference catalogs and the ICD-10-CM catalog.
 * Organizations are not tenants: every clinical table carries `organization_id` and the API
 * filters by the org scope (`apps/api/src/lib/org-scope.ts`).
 */
import { users } from './users.js';
import { t } from '../../dsl/index.js';
import { LOCALE_LENGTH } from '../../translatable.js';

/** Labels of a catalog row per locale; `en` is always present. */
export type LocalizedLabels = Record<string, string>;

export const organizations = t.table(
  'organizations',
  {
    id: t.id(),
    name: t.text('name', { length: 200 }).notNull(),
    /** `local` owns patients (Rotary Club Sirari); `partner` sees the local orgs linked to it (HTC). */
    kind: t.enum('kind', ['local', 'partner']).notNull(),
    /** ISO 3166-1 alpha-2. */
    country: t.text('country', { length: 2 }).notNull(),
    /** `catalog_entries` code of catalog `municipality`; out-of-town is computed against it. */
    cityMunicipalityCode: t.text('city_municipality_code', { length: 64 }),
    timezone: t.text('timezone', { length: 64 }).notNull(),
    defaultLocale: t.text('default_locale', { length: LOCALE_LENGTH }).notNull(),
    /** Short code used in MRNs (`SIR-2026-0001`). */
    mrnPrefix: t.text('mrn_prefix', { length: 8 }).notNull(),
    active: t.boolean('active').notNull().default(true),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [t.unique('organizations_mrn_prefix_uq').on(cols.mrnPrefix)],
);

export const organizationLinks = t.table(
  'organization_links',
  {
    localOrgId: t
      .uuidRef('local_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    partnerOrgId: t
      .uuidRef('partner_org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [
    t.primaryKey({ columns: [cols.localOrgId, cols.partnerOrgId] }),
    t.index('organization_links_partner_idx').on(cols.partnerOrgId),
  ],
);

export const organizationMembers = t.table(
  'organization_members',
  {
    userId: t
      .uuidRef('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    organizationId: t
      .uuidRef('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
  },
  (cols) => [
    t.primaryKey({ columns: [cols.userId, cols.organizationId] }),
    t.index('organization_members_org_idx').on(cols.organizationId),
  ],
);

/** Which chart tabs a user may edit (product SPEC §3). */
export const userSpecialties = t.table(
  'user_specialties',
  {
    userId: t
      .uuidRef('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    specialtyCode: t.text('specialty_code', { length: 64 }).notNull(),
  },
  (cols) => [t.primaryKey({ columns: [cols.userId, cols.specialtyCode] })],
);

/**
 * Every small, translated reference list (specialties, hold reasons, procedures, relationship
 * types, photo views, document categories, screening stations, regions, municipalities). A row
 * with `organization_id = null` is the global default; an organization row with the same
 * `(catalog, code)` overrides it for that organization.
 */
export const catalogEntries = t.table(
  'catalog_entries',
  {
    id: t.id(),
    catalog: t.text('catalog', { length: 32 }).notNull(),
    code: t.text('code', { length: 64 }).notNull(),
    organizationId: t
      .uuidRef('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' }),
    labels: t.json('labels').$type<LocalizedLabels>().notNull(),
    sort: t.integer('sort').notNull().default(0),
    active: t.boolean('active').notNull().default(true),
    /** Catalog-specific attributes (`defaultMinutes`, `isAddon`, `system`, `kind`, `parent`, …). */
    meta: t.json('meta').$type<Record<string, unknown>>(),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [
    t.unique('catalog_entries_uq').on(cols.catalog, cols.organizationId, cols.code),
    t.index('catalog_entries_catalog_idx').on(cols.catalog, cols.sort),
  ],
);

/** ICD-10-CM FY2027 (`docs/standards/icd10cm/`); the program subset ranks first in search. */
export const icd10Codes = t.table(
  'icd10_codes',
  {
    code: t.text('code', { length: 8 }).primaryKey(),
    descriptionEn: t.text('description_en', { length: 512 }).notNull(),
    /**
     * CIE-10-ES 2026 (Spain's official translation of ICD-10-CM); null for the codes it does not
     * have yet (new in FY2026–2027), which then show the English text.
     */
    descriptionEs: t.text('description_es', { length: 512 }),
    billable: t.boolean('billable').notNull(),
    chapter: t.integer('chapter').notNull(),
    needs7thChar: t.boolean('needs_7th_char').notNull(),
    programSubset: t.boolean('program_subset').notNull().default(false),
    /** `icd10SearchText(code, en, es)`: folded code and descriptions in both languages. */
    searchText: t.text('search_text', { length: 1100 }).notNull().default(''),
  },
  (cols) => [t.index('icd10_codes_subset_idx').on(cols.programSubset, cols.code)],
);
