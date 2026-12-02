Implementation stages for this roadmap live in `plan/14-*.md` onward.

# Development roadmap — proposal

Suggested order for building on the platform (internal codename Mjolnir). Each phase leaves something usable. The **January 2027** mission (screening on Sunday the 17th, surgeries from the 18th to the 22nd) is the date that rules: items marked ★ are best done before it.

## Phase 0 — Preparation (on the platform)
- [ ] Read the platform documentation and note what it already solves (users, auth, roles, files, audit, i18n).
- [ ] Multi-organization: `organizations`, `organization_links`, `user_organizations`; organization filter in the data layer. ★
- [ ] Roles (Specialist, Data & registration, Partner team, Org admin, Super-admin) and specialties per user. ★
- [ ] EN/ES i18n in the frontend with react-i18next; language preference per user. ★
- [ ] Catalogs + seed: `packages/db/seed-data/reference-data.json`, ICD-10-CM 2027 (`docs/standards/icd10cm/`). ★
- [ ] Base layout: sidebar (organization, Patients · Rounds · Reports · Admin menu, user + language), mobile-first.

## Phase 1 — Patients ★
- [ ] Patient registration (screen 08, mobile-first): data, cleft diagnosis, address with municipality (Out of town calculated), contacts with legal guardian, social support.
- [ ] Chart (screen 03): side card + tabs; edit permissions per specialty.
- [ ] Notes per specialty, vital signs, studies (file / link / physical), prescriptions.
- [ ] Patient photos and videos with guided views (suggested).
- [ ] Candidacy (statuses + history) and mandatory **next step**.
- [ ] Smart lists (screen 02) with savable filters.
- [ ] Change audit.

## Phase 2 — Rounds and mission ★
- [ ] Round setup (screen 06): tables, schedules, turnover, durations, configurable stations with drag and drop, mission documents.
- [ ] Assign candidates to the round (from smart lists).
- [ ] Screening board (screen 04): circuit through stations, walk-ins, Approve / Hold with reason and next step.
- [ ] Surgery planning (screen 05): drag and drop, automatic times, Not operated, rescheduling.
- [ ] Printable daily OR plan (screen 09), adjust to the HTC example.

## Phase 3 — Post-op and follow-up
- [ ] Operative note, PACU notes, "Cleared for discharge".
- [ ] Automatic follow-ups at discharge (configurable rules) and group review days.
- [ ] Configurable ACPA protocols: next-step suggestions by age and cleft type.

## Phase 4 — Communication
- [ ] Baileys sender in the existing Node worker (`apps/api` worker): link number by QR, send queue with N/X s limit + jitter.
- [ ] Templates with variables and variants; campaigns from smart lists (screen 07); opt-out with "BAJA".
- [ ] Note translation with Groq (no identifying data) through the platform's translation/AI layer (`packages/translation`, `packages/ai`) + cache + "View original".

## Phase 5 — Reports and extras
- [ ] Reports: seen/operated, surgery types, complications, rejected with reason, contact lists.
- [ ] ICHOM measurements.
- [ ] Accountability for funds (when accounting defines the reports).
- [ ] FHIR (US Core) export if required.

## Phase 6 — Offline (phase 2 of the project)
- [ ] Local server on a laptop + travel router + local DNS + valid HTTPS; synchronization with the central server.

## Pending items that block details
- HTC daily plan example · real durations per procedure · accounting reports · ONC certification yes/no · ICHOM dictionary · Spanish PAHO CIE-10 as CSV.
