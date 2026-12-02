# Stage 19 — Reports and extras (Roadmap phase 5)

**Goal.** Program reports and the deferred items.

**Depends on.** Stages 16–18.

**Product refs.** `docs/product/SPEC.md` §8 (ICHOM), §19, §22.

## Tasks

- [x] Reports (`reports.read`, org scope): seen and operated per round, surgery types, complications, rejected/held with reason, contact lists (CSV export). Filters: organization, round, date range. The contact list is the task `patients.contacts_export`; the program report is `GET /v1/reports/program`.
- [ ] ICHOM Standard Set measurements — **blocked**: data dictionary not downloaded yet.
- [ ] Fund accounting — **blocked**: waiting for accounting to define the reports.
- [ ] FHIR US Core export (Patient, RelatedPerson, Condition, AllergyIntolerance, Observation, MedicationRequest, DocumentReference, Provenance) — only if required (ONC certification undecided).

## Stage 20 (project phase 2) — Offline

Local server on a laptop + travel router + local DNS + valid HTTPS, syncing with the central server. Not planned yet; ids are UUIDv7 already so rows can be merged.
