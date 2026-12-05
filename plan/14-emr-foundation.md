# Stage 14 — EMR foundation: organizations, roles, specialties, catalogs (Roadmap phase 0 ★)

**Goal.** Turn the platform into the base of Cleft Care EMR: organizations as rows with partner links, the EMR roles and per-user specialties, translated reference catalogs, the ICD-10-CM 2027 catalog, and the panel shell (organization selector, Patients · Rounds · Reports · Admin, language, logos and credit).

**Scope.** Tenant schema tables, the org-scope helper every clinical repository uses, permissions and seeded roles, the reference seed, `/v1/organizations`, `/v1/catalogs`, `/v1/icd10`, `/v1/me/emr`, and the panel layout.

**Depends on.** Stages 1–13 (platform). Stage 8 (publishing) was removed on 2026-11-30.

**Product refs.** `docs/product/SPEC.md` §2–§4, §9, §17 · `docs/product/DATA-MODEL.md` §1–§2 · `packages/db/seed-data/reference-data.json`.

## Decisions

| Decision | Why |
|---|---|
| Organizations are rows in the tenant database (`organization_id` on every clinical table), not tenants | A partner (HTC) must read several local orgs at once; database-per-tenant isolation forbids that (§6.7). A deployment runs in single mode; multi mode still works (one federation per tenant). |
| Org scope = member orgs ∪ local orgs linked to the member's partner orgs; `orgs.all` → every org | `docs/product/SPEC.md` §2. Computed by `apps/api/src/lib/org-scope.ts` once per request (memoized on `ctx`; no cross-request cache, so membership and link changes apply on the next request). |
| EMR roles are platform RBAC roles (`specialist`, `data_registration`, `partner_team`, `org_admin`, `super_admin`) seeded with permissions; organization membership only decides *which* orgs | Reuses §9.7 (permission cache, roles UI). A user's role is the same in every org they belong to; per-org roles are out of scope until someone needs them. |
| Specialty edit rule lives in the service: a clinical write needs `clinical.write` **and** the target specialty in `user_specialties` | `docs/product/SPEC.md` §3. |
| One generic table `catalog_entries(catalog, code, organization_id?, labels{en,es}, sort, active, meta)` for hold reasons, procedures, relationship types, photo views, document categories, screening stations, regions and municipalities | Each list is small, translated and org-overridable; one table, one API, one admin screen. `organization_id = null` is the global default; an org row with the same code overrides it. |
| Specialties are a catalog too (`catalog = 'specialty'`) | Configurable per organization (SPEC §4). |
| `icd10_codes` is its own table (47 k rows, searched by prefix and text); `program_subset = true` ranks first | `docs/standards/icd10cm/`. |
| Dates without time (`birth_date`, `due_date`) are `text(10)` `YYYY-MM-DD` | The DSL has no dialect-neutral `date`; ISO strings sort correctly. |

## Tables (tenant schema, `packages/db/src/schema/tenant/emr-*.ts`)

- `organizations`: id, name, kind (`local`|`partner`), country (ISO 3166-1 alpha-2), city_municipality_code, timezone, default_locale, active, created_at, updated_at.
- `organization_links`: local_org_id, partner_org_id, created_at · PK(local, partner).
- `organization_members`: user_id, organization_id, created_at · PK(user, org).
- `user_specialties`: user_id, specialty_code · PK.
- `catalog_entries`: id, catalog, code, organization_id (null = global), labels (json `{en, es}`), sort, active, meta (json) · unique(catalog, organization_id, code).
- `icd10_codes`: code (PK), description_en, description_es (CIE-10-ES 2026, Spain's official ICD-10-CM translation; null for the 533 newer codes), search_text (folded code + both descriptions), billable, chapter, needs_7th_char, program_subset.

## Permissions (`packages/schemas/src/permissions.ts`)

`organizations.manage`, `orgs.all`, `catalogs.manage`, `patients.read`, `patients.write`, `clinical.write`, `rounds.read`, `rounds.manage`, `screening.run`, `planning.manage`, `postop.write`, `reports.read`, `whatsapp.send`, `whatsapp.manage`.

| Role | Permissions (besides `users.read`, `files.read/write`, `settings.read`, `translations.review`) |
|---|---|
| `specialist` | patients.read, clinical.write, rounds.read, screening.run, postop.write, reports.read |
| `data_registration` | patients.read, patients.write, rounds.read, screening.run, whatsapp.send |
| `partner_team` | patients.read, clinical.write, rounds.read, screening.run, planning.manage, postop.write, reports.read |
| `org_admin` | all of the above + users.write, roles.manage, audit.read, rounds.manage, catalogs.manage, whatsapp.manage, organizations.manage |
| `super_admin` | `org_admin` + `orgs.all` |

## Endpoints

| Method & path | Permission | Notes |
|---|---|---|
| `GET /v1/me/emr` | (authenticated) | Visible orgs (with kind), member orgs, specialties, `orgsAll` — drives the panel shell |
| `GET /v1/organizations` | patients.read | Orgs in scope |
| `POST /v1/organizations`, `PATCH /v1/organizations/:id` | organizations.manage | |
| `PUT /v1/organizations/:id/links` | organizations.manage | Body: partner org ids |
| `GET /v1/organizations/:id/members`, `PUT /v1/organizations/:id/members/:userId`, `DELETE …` | organizations.manage | |
| `PUT /v1/users/:id/specialties` | users.write | |
| `GET /v1/catalogs/:catalog?organizationId=` | patients.read | Global entries merged with the org's overrides |
| `POST /v1/catalogs/:catalog`, `PATCH /v1/catalogs/:catalog/:id` | catalogs.manage | |
| `GET /v1/icd10?q=&limit=` | patients.read | Code prefix, or every word of the query in the English or Spanish description (any order, accents and case ignored); program subset first, then word-start matches |

## Tasks

- [x] Tables + migrations for both dialects; `spec.md` §7.5 lists them.
- [x] `lib/org-scope.ts`: `orgScope(ctx)`, `assertOrgInScope(ctx, orgId)`, `scopeFilter(column, scope)`, `narrowScope`; unit tests for member, partner and nobody (`test/org-scope.test.ts`); `orgs.all` end to end in `emr-patients.test.ts`.
- [x] Permissions + seeded EMR roles; i18n `roles.seeded.*`.
- [x] Reference seed: `packages/db/src/seed/emr.ts` loads `seed-data/reference-data.json` into `catalog_entries` and the ICD-10-CM CSV into `icd10_codes` (idempotent, only missing rows); called from `seedTenantDatabase` and `seedSystem`.
- [x] Dev demo seed `pnpm seed:demo`: organizations Rotary Club Sirari (local, Santa Cruz) and HTC Southeast (partner, linked) and the invented patients of SPEC §23 (after Stage 15).
- [x] Modules `organizations`, `catalogs`, `icd10`, `emr-me`; isolation manifest entries.
- [x] Panel shell: sidebar with org selector, Patients · Rounds · Reports · Admin, user + EN/ES at the bottom, HTC/Rotary logos and "Developed by Globalnexo"; the platform's admin pages move under Admin.
- [x] Admin › Organizations (orgs, links, members) and Admin › Catalogs; Users page edits specialties (`features/admin/*`, `features/admin/user-specialties.tsx`).

## Acceptance criteria

1. `pnpm typecheck && pnpm lint && pnpm test` pass; `pnpm i18n:check` clean.
2. A partner-team user linked to HTC sees Rotary's org in `GET /v1/organizations`; a specialist of Rotary does not see an unlinked org (API test).
3. `pnpm seed` twice on an empty database creates the catalogs and 47 025 ICD-10 codes once.
4. `GET /v1/icd10?q=Q37` returns program-subset codes first.

## Out of scope

Per-organization roles, organization deletion (deactivate only), the WHO/PAHO CIE-10 Spanish descriptions (pending CSV).
