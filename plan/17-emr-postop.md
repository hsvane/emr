# Stage 17 — Post-op, follow-up and protocols (Roadmap phase 3)

**Goal.** Close the surgical loop (operative note, PACU, cleared for discharge), create follow-ups automatically, run group review days, and suggest next steps from configurable ACPA protocols.

**Depends on.** Stage 16.

**Product refs.** `docs/product/SPEC.md` §8, §12 · `docs/product/DATA-MODEL.md` §4, §7. Post-op and Admin screens are not in the wireframe yet: build them with the chart's visual language and flag them for review.

## Tables

- `operative_notes`: case_id, surgeon_id, procedure_performed, findings, complications (translatable).
- `pacu_notes`: case_id, author_id, body (translatable).
- `surgery_cases.cleared_at`, `cleared_by` (discharge is one button, no form).
- `followup_rules`: organization_id, procedure_code, offset_days, labels, specialty_code.
- `review_days`: organization_id, date, place, doctor_user_id, notes; `review_day_patients`: review_day_id, patient_id, notified_at.
- `protocol_steps`: organization_id (null = ACPA default), cleft_type (ICD-10 prefix or `any`), step_code, specialty_code, age_from_months, age_to_months, procedure_code, sort.

## Rules

- Cleared for discharge creates one next step per matching follow-up rule (`created_from = discharge`), due `cleared_at + offset_days`.
- Protocol suggestions: for the patient's cleft diagnosis and age, steps whose window is open or opens within 60 days and are not done → shown on Overview's treatment path and as "Suggested next step"; never created automatically.
- Review day: adding patients optionally queues a WhatsApp campaign (Stage 18).

## Endpoints

`POST /v1/cases/:id/operative-note`, `POST /v1/cases/:id/pacu-notes`, `POST /v1/cases/:id/discharge` (postop.write) · `GET /v1/rounds/:id/postop` · `GET/POST/PATCH /v1/review-days`, `PUT /v1/review-days/:id/patients` · `GET/PUT /v1/followup-rules`, `GET/PUT /v1/protocols` (catalogs.manage) · `GET /v1/patients/:id/protocol`.

## Tasks

- [x] Tables + migrations.
- [x] Modules `postop`, `protocols`; tests for discharge follow-ups and protocol windows.
- [x] Panel: round Post-op tab, review days, Admin › Protocols and follow-up rules, Overview treatment path.
  Follow-ups: `PostopCase` does not return the follow-ups created by discharge (the tab shows the patient's current next step); no `/v1/patients` smart list for open discharge follow-ups (the review-day picker filters `list=active` client-side); no doctor picker on review days.
