# Stage 15 — Patients, chart, candidacy and next step (Roadmap phase 1 ★)

**Goal.** Register patients (mobile-first), keep their chart (side card + specialty tabs), track candidacy and the mandatory next step, and find them through smart lists.

**Depends on.** Stage 14.

**Product refs.** `docs/product/SPEC.md` §6, §7, §9, §13–§16, §23 · `docs/product/DATA-MODEL.md` §3–§5, §9 · `docs/product/requirements/patient-data.md` · wireframe screens 02, 03, 08.

## Tables (`schema/tenant/emr-patients.ts`, `emr-clinical.ts`)

Every table has `organization_id` (denormalized from the patient so the org scope filters without joins), `created_at`, `updated_at`; patient-owned rows cascade on patient delete (soft delete via `patients.deleted_at`).

- `patients` (FHIR Patient): mrn (unique, `<ORG>-<YYYY>-<seq>` generated in the transaction), given_names, father_family, mother_family, family (full), name_use, birth_date, sex (`female`|`male`|`unknown`), phone, email, preferred_locale, interpreter_needed, photo_file_id, deceased_at, notes, address (country, region_code, municipality_code, line, neighborhood_reference, postal_code), social support (needs_lodging, needs_transport, needs_financial, support_notes), candidacy_status (`candidate`|`on_hold`|`ready`|`scheduled`|`operated`), hold_reason_code, hold_notes, stage (free code), created_by, updated_by, deleted_at.
- `patient_identifiers`: type (`ci`|`birth_certificate`|`passport`|`ti`|`cc`|`other`), country, value.
- `patient_contacts` (RelatedPerson): relationship_code, name, phone, whatsapp, email, is_legal_guardian, is_emergency, lives_with_patient, same_address, whatsapp_opted_out_at, sort.
- `patient_conditions` (Condition): icd10_code, side (`left`|`right`|`bilateral`|null), status (`pending`|`active`|`resolved` → FHIR mapping in patient-data §4), is_cleft_diagnosis, onset_date, notes.
- `patient_allergies` (AllergyIntolerance): substance, reaction, severity, status.
- `candidacy_events`: status, hold_reason_code, notes, changed_by, changed_at (history; the current value is denormalized on `patients`).
- `external_providers`: organization_id, name, kind (`health_post`|`health_center`|`public_doctor`|`private_doctor`), place, phone.
- `next_steps`: what, specialty_code, assignee_type (`user`|`external`|`unassigned`), assignee_user_id, external_provider_id, due_date, status (`open`|`done`|`cancelled`), created_from (`hold`|`protocol`|`discharge`|`manual`), done_at, done_by, done_note.
- `clinical_notes` (Composition): specialty_code, author_id, note_type, title, body (**translatable**, §15.4), encounter_date, round_id (nullable).
- `observations` (Observation): code (LOINC: 29463-7 weight, 8302-2 height, 8310-5 temperature, 882-1 blood type, 8287-5 head circumference…), value, unit, effective_at, specialty_code, round_id.
- `prescriptions` (MedicationRequest): specialty_code, prescriber_id, medication, dose, duration, status (`active`|`ended`), prescribed_at, notes.
- `studies` (DocumentReference): kind (`file`|`link`|`physical`), file_id, url, physical_location, study_type, requested_by_specialty, study_date, notes.
- `patient_media` (Media): file_id, kind (`photo`|`video`), view_code, session (`registration`|`screening`|`pre_op`|`post_op`|`feeding`|`speech`), round_id, taken_at.
- `consents` (Consent): type (`surgery`|`photo_data_use`), file_id, signed_by_contact_id, signed_at.
- `saved_lists`: organization_id, owner_user_id (null = shared), name, filter (json), sort.

## Rules (service layer, tested)

- Minor (< 18 at save time) → at least one contact with `is_legal_guardian` (422 `guardian_required`).
- No patient phone/email and no contact phone → warning in the response (`warnings: ['no_phone']`), never a block.
- Every active patient (not deceased, not deleted, status ≠ `operated` with no open follow-up…) keeps ≥ 1 open next step: completing or cancelling the last one requires a replacement in the same request (409 `next_step_required`).
- `on_hold` requires `hold_reason_code` from catalog `hold_reason` and a next step in the same request; clearing a hold sets `ready`.
- Candidacy transitions: candidate → on_hold|ready; on_hold → ready|candidate; ready → on_hold|scheduled; scheduled → ready|on_hold|operated; operated → candidate (new procedure). Every change writes `candidacy_events` and an audit entry.
- Clinical writes (`clinical_notes`, `observations`, `prescriptions`, `studies` with a specialty) require `clinical.write` and the specialty in the author's `user_specialties` (403 `specialty_forbidden`); org admins are not exempt.
- Out of town is computed: patient `municipality_code` ≠ the round's city (or the org's city when no round context).
- Age and age group are computed on read (`newborn` < 29 days, `infant` < 1 y, `child` 1–11, `adolescent` 12–17, `adult` ≥ 18).
- Photos, videos, consents: the chart returns `suggestions` (missing standard views, unsigned consents); nothing blocks.

## Endpoints (`/v1`, all filtered by org scope)

| Method & path | Permission |
|---|---|
| `GET /v1/patients?list=&q=&specialty=&ageGroup=&roundId=&organizationId=&cursor=` | patients.read |
| `POST /v1/patients` (patient + contacts + identifiers + social support; cleft diagnosis and first next step optional: without a next step the service opens the default "Screening evaluation", owned by surgery or the first active specialty, `created_from = protocol`) | patients.write |
| `GET /v1/patients/:id` (chart: patient, side card, contacts, conditions, allergies, active meds, open next step, last done, suggestions) | patients.read |
| `PATCH /v1/patients/:id`, `DELETE /v1/patients/:id` | patients.write |
| `PUT /v1/patients/:id/contacts` | patients.write |
| `POST/PATCH/DELETE /v1/patients/:id/conditions[/:conditionId]`, `…/allergies[/:id]`, `…/identifiers[/:id]` | patients.write (conditions: clinical.write too) |
| `POST /v1/patients/:id/candidacy` `{status, holdReasonCode?, notes?, nextStep?}` | patients.write or screening.run |
| `GET /v1/patients/:id/timeline?kinds=` | patients.read |
| `GET/POST /v1/patients/:id/next-steps`, `PATCH /v1/next-steps/:id` | patients.read / patients.write or clinical.write |
| `GET/POST /v1/patients/:id/notes`, `PATCH /v1/notes/:id` (author only) | patients.read / clinical.write + specialty |
| `GET/POST /v1/patients/:id/observations` | patients.read / clinical.write + specialty |
| `GET/POST /v1/patients/:id/prescriptions`, `PATCH /v1/prescriptions/:id` | patients.read / clinical.write + specialty |
| `GET/POST /v1/patients/:id/studies`, `DELETE /v1/studies/:id` | patients.read / clinical.write + specialty |
| `GET/POST /v1/patients/:id/media`, `DELETE /v1/media/:id` | patients.read / patients.write or clinical.write |
| `GET/POST /v1/patients/:id/consents` | patients.read / patients.write |
| `GET/POST /v1/external-providers` | patients.read / patients.write |
| `GET/POST /v1/saved-lists`, `DELETE /v1/saved-lists/:id` | patients.read |

Built-in smart lists (`list=`): `active`, `minors_ready`, `on_hold`, `next_step_overdue`, `round:<id>`, `orthodontics`, `speech_therapy`, `out_of_town`, `needs_support`.

## Tasks

- [x] Tables + migrations (both dialects); `spec.md` §7.5.
- [x] TypeBox DTOs in `packages/schemas/src/emr.ts`.
- [x] Module `patients` (CRUD, contacts, identifiers, conditions, allergies, candidacy, timeline, smart lists, saved lists, external providers, next steps).
- [x] Module `clinical` (notes with content translation, observations, prescriptions, studies, media, consents); `make-field-translatable` skill for `clinical_notes.body`.
- [x] Tests: guardian rule, next-step invariant, hold rule, transitions, specialty permission, org visibility (member, partner, unlinked), out-of-town.
- [x] Panel: Patients page (smart lists left, compact table, filters, search, "Message this list"), New patient (mobile-first 4-step form: patient, where they live, guardian and contacts, social support; registration staff are not clinicians, so diagnosis, photos, documents and the next step are completed from the chart), Patient chart (side card + tabs Overview · specialties · Studies · Prescriptions · Photos & videos; "View only" on tabs the user cannot edit; "Translated from Spanish · View original").
  Follow-ups (not built yet): per-list counts (the API returns none), Edit patient page, "Find in chart", growth table with z-scores, guided photo capture; `suggestions` are `photo:<view>`/`consent:<type>` strings the chart parses — a structured DTO would be sturdier.
- [x] Demo seed: SPEC §23 patients.
- [x] Isolation manifest entries.

## Acceptance criteria

1. Tests above pass on Postgres and MariaDB.
2. Saving a 6-month-old without a guardian fails with `guardian_required`; with one, succeeds and gets an MRN.
3. Putting a patient on hold without a reason fails; with one, an open next step exists and the change is in `audit_log`.
4. A Pediatrics specialist cannot write a Surgery note (403) but reads it.
