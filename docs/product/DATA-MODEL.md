# Data model — initial proposal (Postgres or MariaDB)

Starting point for the platform migrations (both dialect folders) and seed. **It is a proposal**: adjust it to what the platform (internal codename Mjolnir) already provides (users, roles/RBAC, sessions/MFA, files, audit, content translation) before creating new tables. The "FHIR" column indicates the reference resource, so FHIR export can be added later without redoing the model.

Conventions:
- Ids follow the platform convention (`packages/db/src/ids.ts`); `uuid` CHAR(36) on entities exposed through the API or to be synchronized (phase 2 offline).
- `created_at`, `updated_at`, `deleted_at` (soft delete) on all business tables.
- `created_by`, `updated_by` → platform user.
- **Every clinical table carries `organization_id`** and access is filtered by it in the model/service, not only in the frontend.
- Codes (ICD-10, HL7 RoleCode, ISO 3166-2, statuses) are stored as codes; the label comes from catalog tables with translation.
- Dates in UTC; time zone per organization.
- The platform already provides users, roles/RBAC, sessions/MFA, files, `audit_log` and content translation (`content_translations`); tables below that overlap (e.g. `audit_log`, `note_translations`) are covered by the platform.
- Organizations are rows in a single tenant database, with `organization_id` on every clinical table and `organization_links` for partner visibility (not one database per organization).

## 1. Organizations and access

| Table | Key fields | Notes |
|---|---|---|
| `organizations` | name, type (`local` \| `partner`), country, timezone, default_language | Rotary Club Sirari = local; HTC Southeast = partner |
| `organization_links` | local_org_id, partner_org_id, active | Which partner sees which local organization |
| `user_organizations` | user_id, organization_id, role (`specialist` \| `data` \| `partner` \| `org_admin` \| `super_admin`) | Extends the platform users |
| `user_specialties` | user_id, specialty_code | Defines which tab they can edit |
| `user_preferences` | user_id, language (`en` \| `es`…) | Interface and reading language |

Visibility rule: a user sees patients of their organizations + the local organizations linked to their partner organizations. The system `super_admin` sees everything.

## 2. Catalogs (with translation)

| Table | Content |
|---|---|
| `specialties` | code, sort, active, per organization (General & Nutrition, Pediatrics, Anesthesia, Surgery, Orthodontics, Speech therapy, Psychology, ENT + own) |
| `procedures` | code, default_minutes, is_addon (frenuloplasty = 0 min) |
| `hold_reasons` | ICD-10 code or own code (malnutrition, anemia, URI, ate before surgery…) |
| `relationship_types` | HL7 v3 RoleCode (MTH, FTH, GUARD, GRMTH…) |
| `regions` | country, ISO 3166-2 (BO-S, CO-ANT…), name |
| `municipalities` | region_code, name | To calculate *Out of town* |
| `icd10_codes` | code, description_en, description_es, billable, chapter, needs_7th_char, source (`CM-2027` \| `WHO`) | Load from `docs/standards/icd10cm/` |
| `translations` | table, row_id, field, language, text | Catalog labels per language |

Suggested initial values: `packages/db/seed-data/reference-data.json`.

## 3. Patients and contacts

| Table | FHIR | Key fields |
|---|---|---|
| `patients` | Patient | uuid, organization_id, mrn (generated), given_names, father_family, mother_family, family (full), birth_date, sex (`female`\|`male`\|`unknown`), preferred_language, interpreter_needed, photo_file_id, deceased_at, notes |
| `patient_identifiers` | Patient.identifier | patient_id, type (CI, birth certificate, passport, TI/CC), country, value |
| `patient_addresses` | Patient.address | country, region_code, municipality_id, line, neighborhood_reference, postal_code |
| `patient_contacts` | RelatedPerson | patient_id, relationship_code, name, phone, whatsapp, email, is_legal_guardian, is_emergency, lives_with_patient, same_address, whatsapp_opted_out_at |
| `patient_social_support` | — | patient_id, needs_lodging, needs_transport, needs_financial, notes_given |
| `patient_conditions` | Condition | patient_id, icd10_code, side (left/right/bilateral), clinical_status (active/resolved), verification_status (provisional/confirmed), is_cleft_diagnosis, onset, notes |
| `patient_allergies` | AllergyIntolerance | patient_id, substance, reaction, severity, status |

Rules:
- Under 18 → at least one contact with `is_legal_guardian = 1` in order to save.
- No patient phone or email → warning if no contact has a phone.
- `out_of_town` is **calculated** (patient's municipality ≠ round's city), not stored.
- Age and age group are calculated when displayed.

## 4. Program: candidacy and next step

| Table | Key fields |
|---|---|
| `candidacy_status_history` | patient_id, status (`candidate`\|`on_hold`\|`ready`\|`scheduled`\|`operated`), hold_reason_code, notes, changed_by, changed_at |
| `patients.candidacy_status` | current status (denormalized for fast lists) |
| `next_steps` | patient_id, what, specialty_code, assignee_type (`user`\|`external`\|`unassigned`), assignee_user_id, external_provider_id, due_date, status (`open`\|`done`\|`cancelled`), created_from (`hold`\|`protocol`\|`discharge`\|`manual`) |
| `external_providers` | organization_id, name, kind (posta, health center, state, private), place, phone |
| `protocols` / `protocol_steps` | organization_id, cleft_type, step, specialty_code, age_from_months, age_to_months, procedure_code | ACPA base, editable |

Rule: every active patient must have at least one open `next_steps` (validate when closing one).

## 5. Clinical notes and translation

| Table | FHIR | Key fields |
|---|---|---|
| `clinical_notes` | Composition / Encounter | patient_id, specialty_code, author_id, note_type, title, body, language, encounter_date, round_id (nullable) |
| `note_translations` | — | note_id, target_language, body, engine (`groq`), source_hash, created_at | Invalidated if `source_hash` changes. Covered by the platform (`content_translations`) |
| `observations` | Observation | patient_id, code (LOINC: weight, height, temperature, blood type…), value, unit, effective_at, round_id |
| `prescriptions` | MedicationRequest | patient_id, specialty_code, prescriber_id, medication, dose, duration, status (`active`\|`ended`), prescribed_at |
| `studies` | DocumentReference | patient_id, kind (`file`\|`link`\|`physical`), file_id, url, physical_location, study_type, requested_by_specialty, date, notes |
| `patient_media` | Media / DocumentReference | patient_id, file_id, kind (`photo`\|`video`), view (`frontal`\|`profile`\|`nasal_base`\|`intraoral`\|other), session (`registration`\|`screening`\|`pre_op`\|`post_op`\|`feeding`\|`speech`), round_id, taken_at |
| `consents` | Consent | patient_id, type (`surgery`\|`photo_data_use`), file_id, signed_by_contact_id, signed_at |

## 6. Rounds, screening and planning

| Table | Key fields |
|---|---|
| `surgery_rounds` | organization_id, partner_org_id (nullable), type (`mission`\|`local`), name, hospital, city_municipality_id, screening_date, surgery_start_date, surgery_end_date (nullable for `local`: check-ups or data collection only), tables_count, first_case_time, close_time, turnover_minutes |
| `round_procedure_durations` | round_id, procedure_code, minutes |
| `screening_station_defaults` | organization_id, code, label, kind (`required`\|`optional`), sort |
| `round_stations` | round_id, code, label, kind, active, sort, is_custom |
| `round_candidates` | round_id, patient_id, source (`preloaded`\|`walk_in`), added_at |
| `screening_visits` | round_id, patient_id, current_station_code, result (`approved`\|`on_hold`\|null), arrived_at, finished_at |
| `screening_station_events` | screening_visit_id, station_code, user_id, started_at, finished_at, notes |
| `surgery_cases` | round_id, patient_id, case_date, table_no, sort, planned_start (calculated and stored on move), duration_minutes, duration_adjusted, adjust_reason, status (`planned`\|`not_operated`\|`done`), not_operated_reason |
| `surgery_case_procedures` | case_id, procedure_code, minutes |
| `round_documents` | round_id, file_id, kind (`pdf`\|`image`\|`video`\|`other`), category, title, uploaded_by |

Schedule calculation: for each (day, table) in `sort` order: `start = first_case_time` for the first; `start(n) = end(n-1) + turnover_minutes`; `end = start + duration_minutes`. Recalculate in the backend when saving each move (and in the frontend for the instant view).

## 7. Post-op

| Table | Key fields |
|---|---|
| `operative_notes` | case_id, surgeon_id, procedure_performed, findings, complications |
| `pacu_notes` | case_id, author_id, body |
| `discharges` | case_id, cleared_by, cleared_at |
| `review_days` | organization_id, date, place, doctor_id; `review_day_patients` (review_day_id, patient_id) |
| `followup_rules` | organization_id, procedure_code, offset_days, label | Follow-ups created at discharge |

## 8. WhatsApp

| Table | Key fields |
|---|---|
| `wa_senders` | organization_id, phone, label, session_path (Baileys), status, rate_messages, rate_seconds, jitter_min_s, jitter_max_s |
| `wa_templates` | organization_id, name, language; `wa_template_variants` (template_id, body) |
| `wa_campaigns` | sender_id, template_id, created_by, source_list (smart list filter), only_replied_before, status |
| `wa_messages` | campaign_id, patient_id, contact_id, phone, variant_id, rendered_body, status (`queued`\|`sent`\|`failed`\|`skipped`), skip_reason, sent_at, error |
| `wa_inbound` | sender_id, phone, body, received_at | Detects "BAJA" → `patient_contacts.whatsapp_opted_out_at` |

Sending runs inside the platform's existing Node worker process (`apps/api` worker; Baileys is a Node library), reading the job queue and respecting the per-number limit.

## 9. Smart lists and audit

| Table | Key fields |
|---|---|
| `saved_lists` | organization_id, owner_user_id (nullable = shared), name, filter_json, sort |
| `audit_log` | user_id, organization_id, entity, entity_id, action, before_json, after_json, at, ip | FHIR Provenance. Covered by the platform (`audit_log`) |

Still to be defined: `funds` / accountability (waiting for accounting).
