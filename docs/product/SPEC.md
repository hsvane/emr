# SPEC — Cleft Care EMR

Version 2 · 2026-11-30 · consolidated from the design sessions with Hans.
Reference wireframe: `design/EMR-System-Wireframe-v2.html` (open in the browser; EN/ES).

Web-based medical records system for **cleft lip and palate** programs. Pilot: **Rotary Club Sirari** (Santa Cruz de la Sierra, Bolivia) + **Healing the Children Southeast** (USA). HTC comes once a year to operate; in addition there is a permanent program with local specialists all year round.

Code base: the platform in this repository (internal codename **Mjolnir**): Fastify + TypeScript API and worker (`apps/api`), React + TypeScript admin panel (`apps/adminpanel`), Drizzle with a dialect-agnostic table layer, Postgres or MariaDB. Users, authentication, security and file upload already exist in the platform and are **not specified here**, except for the changes this spec requests (multi-organization, roles, per-specialty permissions).

---

## 1. Goals

- Meet US EMR standards: HL7 FHIR **US Core 9.0.0** (USCDI v6) as the reference data model; diagnoses in **ICD-10-CM** by default, with a WHO/PAHO ICD-10 (CIE-10) option.
- **Never lose track of a patient**: always know the last thing that was done and what the next step is.
- Easily group patients: minors ready for surgery, in orthodontics, seeing a given specialist, on hold by reason, etc.
- Give order and information to visiting teams (missions) and local specialists.
- Screens with a lot of information in little space, **minimal menu**, easy to learn for first-time users.

General rule: the US EMR standard is always applied; when something local does not fit, the difference is documented and the standard is applied anyway (see `docs/product/requirements/patient-data.md` §5).

## 2. Multi-organization model

- **Local organization** (e.g. Rotary Club Sirari): owner of its patients, who may come from all over the country. Its users only see its patients.
- **International partner** (e.g. HTC Southeast; in the future HTC North, HTC West…): linked to one or more local organizations. Its members see **all** patients of the linked organizations.
- **Super-administrators**: of the system (see everything), of the international partner (all its linked organizations) and of each organization.
- Ready to scale to other Rotary clubs, HTC chapters and other organizations.
- Every clinical record carries `organization_id`; the organization filter is applied in the data access layer, never only in the interface.
- Organizations are rows in a single tenant database, with `organization_id` on every clinical table and `organization_links` for partner visibility (not one database per organization).

## 3. Roles and permissions

| Role | What it does |
|---|---|
| **Specialist** | Sees all tabs of the chart; **edits only the tab of their specialty**. |
| **Data & registration** | Registers patients, runs the screening circuit, contacts families via WhatsApp. |
| **Partner team (HTC)** | Sees the patients of the linked organizations; review at screening, surgery planning. |
| **Org admin** | Users, rounds, protocols, templates, default stations of their organization. |
| **Super-admin** | Same as Org admin across all organizations in their scope. |

A user can have one or more specialties assigned.

## 4. Specialties

General & Nutrition (general physician, sees nutrition) · Pediatrics · Anesthesia · Surgery (includes orthognathic) · Orthodontics · Speech therapy · Psychology · ENT. List configurable per organization (more can be added, e.g. Dentistry, Social work).

## 5. Surgery rounds

- A round can be a **mission** of an international partner or a **local round** with local surgeons (e.g. July/August 2027 if the hospital approves it).
- Per-round configuration: organization, team/partner, hospital, round city, screening day, surgery days, **number of tables** (e.g. 3; HTC wanted 4, the hospital allows 3), start and closing time, **turnover time between cases** (e.g. 10 min), **standard durations per procedure**.
- Patients are assigned as candidates **months in advance** (recruitment from Sept/Oct for the January mission), so the visiting team sees them ahead of time.
- Round navigation: Setup · Screening · Surgery planning · Daily OR plan · Post-op · Documents.

### 5.1 Screening stations (configurable)

- **Default** stations (defined in Admin, in this order): Registration → Triage → HTC review & photos → Pediatrics → Anesthesia → Surgery → Speech therapy (optional) → Psychology (optional).
- In each round you can: **add** your own stations, **reorder with drag and drop** (and with arrows as an accessible alternative), enable/disable, mark as **required or optional**, remove the added ones, and **restore defaults**.
- In local rounds, "HTC review & photos" is disabled by default.

### 5.2 Mission documents

- Each round has a **Documents** section to keep PDFs, photos and videos at hand (agreement with the hospital, team list, consent forms, fasting instructions, photos of the operating room, training videos…).
- Upload with a button or by dragging files, take a photo/video from the device, filter by type (PDF / Photos / Videos), category, size, who and when, open and delete.
- Visible to the organization and the partner team of that round. Uses the platform's file system.

## 6. Patient candidacy status

Lives on the patient, not on the round:
`Candidate` → `On hold` → `Ready for surgery` → `Scheduled` → `Operated`

- **On hold** requires a **coded** medical reason (malnutrition, anemia, cold…) and creates a follow-up next step.
- When resolved, it returns to `Ready for surgery` and appears in the candidate list of **any** future round (mission or local).
- A rejected patient never leaves the program. Every status change is audited.

## 7. Next step

Every active patient always has a pending next step:
- **What** (e.g. "Treat anemia", "Pediatric evaluation").
- **Required specialty** (mandatory).
- **Who** (optional): physician of the organization, **external provider** (health post or health center, state or private physician, with name and place) or "to be assigned".
- **Expected review date**; if it expires without an update, it appears in "Next step overdue".

## 8. Treatment protocols

- Base: **ACPA Parameters of Care (2024)**; ages and steps **configurable per organization**.
- Depending on cleft type and age, the system suggests the next step and warns when the patient reaches the age for a procedure (references: cheiloplasty 3–6 mo, palatoplasty 9–18 mo, alveolar bone graft 8–11 y).
- Outcome measures according to the **ICHOM Standard Set** for cleft lip and palate (7 time points; hearing, breathing, feeding, speech, oral health, appearance, psychosocial well-being). Its data dictionary (Excel) is still to be downloaded.

## 9. Navigation

Main menu: **Patients · Rounds · Reports · Admin**. Organization selector at the top of the sidebar; EN/ES language selector at the bottom, next to the user.

### 9.1 Patients · smart lists
Compact table: patient, diagnosis, status, last done, next step (with due date), origin and social support. Smart lists on the left (savable): All active · Minors ready for surgery · On hold · Next step overdue · candidates of a round · In orthodontics · In speech therapy · Out of town · Needs social support. Filters by specialty, age group and round. Search by name, MRN, guardian or phone. "Message this list" button (WhatsApp).

### 9.2 Patient chart
- **Fixed side card** on all tabs: photo, name, age, sex, birth date, MRN, cleft diagnosis, candidacy status and reason, **highlighted next step** (with Update / Clear hold), last done, stage, round, allergies, weight, guardian with WhatsApp, origin, social support flags, active medication, suggested pending items (photos, consents).
- **Tabs**: Overview · General & Nutrition · Pediatrics · Anesthesia · Surgery · Orthodontics · Speech therapy · Psychology · ENT · Studies · Prescriptions · **Photos & videos** (last).
- **Overview**: treatment path (protocol), candidacy, unified timeline with filters (notes, vital signs, studies, prescriptions, status).
- **Specialty tabs**: notes, evaluations, next steps of that specialty. Only the specialist of that area edits; others see "View only".
- **Photos & videos**: grouped by session (registration, screening, feeding and speech, pre/post surgery); filters All / Photos / Videos; missing standard views shown as "+ Take photo"; pre/post comparison after surgery.

## 10. Screening (Sunday before surgery week)

- Circuit through the round's stations (§5.1). **Screening board**: columns per station with patient cards and a counter; each physician can see only their own queue.
- Preloaded candidates + same-day **walk-ins**.
- In Surgery: **Approve** (moves to planning) · **Hold…** (coded reason + next step) · move to optional stations.

## 11. Surgery planning

- **Drag and drop** board: tabs per day, columns = tables; on the left, "Ready, not scheduled", with those **from out of town first**.
- Dragging assigns; dragging within a table reorders; cases can be moved between tables and days (also with arrows and an "Add to…" button).
- **Automatic times**: table start + duration + turnover (e.g.: 30 + 10 + 60 + 10 → the third starts at 1 h 50). Recalculated with every move.
- **Standard duration** per procedure, editable per patient (±15 min), marked "adjusted" with an optional reason. Several procedures in one case: they are **added up**; minor ones (frenulum) can last 0.
- **Not operated…** with a reason (ate, sick…) → returns to the list and is rescheduled. New patients are added during the week. Everything audited.
- Visual alert if a table ends after the closing time.

## 12. Post-op

1. Surgeon's operative note.
2. PACU: optional notes.
3. "Cleared for discharge": one button with date and who, no form.
4. At discharge, follow-up next steps with local surgeons are created; **configurable timings**.
- **Group review day**: date, physician and place; several patients at once, with WhatsApp notice.

## 13. Studies
FHIR `DocumentReference`. Each study can be: an uploaded file (PDF or scan), a web link, or just a record of existence (e.g. a CD kept in a physical archive). Fields: date, type, who requested it, notes.

## 14. Prescriptions
Only what the program prescribed is recorded (no dispensing control): medication, dose, duration, physician, date, status. They appear in the prescriber's tab, in Prescriptions and as active medication in the side card.

## 15. Clinical photos and consents
Guided standard views (frontal, profile, nasal base, intraoral) pre and post surgery, and photos of signed consents (surgery; use of photos and data). **Suggested, never mandatory**: soft warning if missing.

## 16. Origin and social support
- **Out of town**: calculated by comparing the patient's municipality with the round's city; gives priority in planning.
- Flags: needs lodging, transport, financial assistance; note of what was given. Icons in the side card, in lists and on the board.

## 17. Languages
- Bilingual **English/Spanish**, extensible (Portuguese…). Each user chooses their language; selector visible at sign-in and in the sidebar.
- Interface: **react-i18next** (initial glossary in `packages/i18n/glossary-en-es.json`).
- Structured data as **codes** (ICD-10, SNOMED, own lists) with a label per language; prefer lists and checkboxes over free text.
- Free text: the original is stored with its language; it is translated the first time someone with another language opens it and is cached; if the author edits, it is invalidated. "Translated from Spanish · View original" is shown.
- Translation engine for now: **Groq** (LLM), used through the platform's translation/AI layer (`packages/translation`, `packages/ai`), sending only the note text, without identifying data. Dictation: the device keyboard's own.

## 18. WhatsApp
- **Baileys** (unofficial; there is no Meta API). One number per organization at the start; support several.
- Patient groups (from any smart list) and bulk sending.
- **Configurable limit**: N messages every X seconds per number, plus random delay.
- Templates with variables (`{patient}`, `{guardian}`, `{date}`, `{time}`, `{hospital}`) and several rotating variants.
- Mandatory opt-out line; if they reply "BAJA", it is marked automatically. Option "only contacts who replied before".
- Risk: the number being blocked. Use a dedicated number.
- The Baileys sender runs inside the platform's existing Node worker process (`apps/api` worker), reading the job queue.

## 19. Reports
- Seen and operated, surgery types, complications, rejected with reason; more will be added.
- **Daily OR plan** (printed every morning): by table and time, photo, procedure, medical alerts and guardian's phone. Copies for PACU, surgery, HTC administrator and Rotary. Provisional format until the HTC example is received.
- Contact lists for the local organization.

## 20. Devices and connectivity
- Web only, **no app to install**. Mobile-first: screening forms are filled in on the phone.
- **Phase 2**: offline local server (laptop + travel router + local DNS + valid HTTPS) with synchronization to the central server.

## 21. Audit
Every change to any record stores who, when and the previous value (FHIR `Provenance`). Includes status changes, planning moves and WhatsApp sends.

## 22. Pending
- Costs and accountability for funds given to local physicians: to be defined with accounting.
- HTC's daily OR plan example.
- Real standard durations per procedure (today: placeholder values; palatoplasty 1 h 30 was given by Hans).
- Whether US ONC certification is pursued.
- ICHOM data dictionary; USCDI v6 PDF; CIE-10 OPS as CSV.
- Screens not yet diagrammed: Post-op, Reports, Admin (users, organizations, protocols, templates, default stations), audit.

## 23. Example patients (invented data)
1. **Mateo Alejandro Choque Mamani** — 6 mo, male, Santa Cruz. Q37.5. `On hold` for E44.0. Next step: nutritional recovery follow-up (General & Nutrition). Guardians: Rosa Mamani (mother), Juan Choque (father). Needs transport.
2. **Valentina Rojas Flores** — 11 mo, female, Montero (Out of town). Q35.5. `Ready for surgery`, palatoplasty in the January 2027 mission.
3. **Santiago Mamani Cruz** — 9 y, male, Cochabamba (Out of town). Q37.5 operated (2017 lip, 2018 palate). In orthodontics and speech therapy; next step: alveolar bone graft evaluation. Needs lodging and financial assistance.
4. **Camila Vargas** — 4 mo, screening walk-in, Q36.9, no phone.
The wireframe also includes other filler patients to populate lists and boards.
