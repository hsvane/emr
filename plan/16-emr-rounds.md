# Stage 16 — Surgery rounds, screening and planning (Roadmap phase 2 ★)

**Goal.** Run a mission (or local round) end to end before January 2027: setup, candidates, Sunday screening by stations, drag-and-drop OR planning with automatic times, and the printable daily OR plan.

**Depends on.** Stage 15.

**Product refs.** `docs/product/SPEC.md` §5, §10, §11, §19 · `docs/product/DATA-MODEL.md` §6 · wireframe screens 04, 05, 06, 09.

## Tables (`schema/tenant/emr-rounds.ts`)

- `surgery_rounds`: organization_id, partner_org_id, type (`mission`|`local`), name, hospital, city_municipality_code, screening_date, surgery_start_date, surgery_end_date (both null for a local round without surgery), tables_count, first_case_time (`HH:MM`), close_time, turnover_minutes, status (`planning`|`active`|`closed`).
- `round_procedure_durations`: round_id, procedure_code, minutes · PK.
- `round_stations`: round_id, code, labels (json), kind (`required`|`optional`), active, sort, is_custom. Created from catalog `screening_station` (org override or global); `htc_review` (meta `mission_only`) inactive on local rounds.
- `round_candidates`: round_id, patient_id, source (`preloaded`|`walk_in`), added_at · PK(round, patient).
- `screening_visits`: round_id, patient_id, current_station_code, result (`approved`|`on_hold`|null), arrived_at, finished_at.
- `screening_station_events`: visit_id, station_code, user_id, started_at, finished_at, notes.
- `surgery_cases`: round_id, patient_id, case_date, table_no, sort, planned_start, duration_minutes, duration_adjusted, adjust_reason, status (`planned`|`not_operated`|`done`), not_operated_reason.
- `surgery_case_procedures`: case_id, procedure_code, minutes.
- `round_documents`: round_id, file_id, kind (`pdf`|`image`|`video`|`other`), category_code, title, uploaded_by.

## Rules

- Schedule: per (day, table) ordered by `sort`: first starts at `first_case_time`; `start(n) = end(n-1) + turnover`; `end = start + duration`. Recomputed in the backend on every move (pure function `computeSchedule`, unit-tested with the SPEC example 30 + 10 + 60 + 10 → third case at +1 h 50) and mirrored in the panel for instant feedback. Overrun past `close_time` is flagged.
- Case duration = sum of procedure minutes (round override → catalog default); add-ons may be 0; per-patient adjustment ±15 min steps marks `duration_adjusted`.
- Approve at the Surgery station → candidacy `ready`. Hold → coded reason + next step (Stage 15 rule). Scheduling a case → `scheduled`; Not operated → back to `ready` with the reason, case leaves the board; Done → `operated`.
- Ready-not-scheduled list puts out-of-town patients first.
- Every move is audited.

## Endpoints

| Method & path | Permission |
|---|---|
| `GET/POST /v1/rounds`, `GET/PATCH /v1/rounds/:id` | rounds.read / rounds.manage |
| `PUT /v1/rounds/:id/durations`, `PUT /v1/rounds/:id/stations`, `POST /v1/rounds/:id/stations/reset` | rounds.manage |
| `GET/POST /v1/rounds/:id/candidates`, `DELETE …/:patientId` | rounds.read / rounds.manage or patients.write |
| `GET /v1/rounds/:id/screening`, `POST /v1/rounds/:id/screening/arrive` (a preloaded candidate arrives or a registered patient walks in), `POST /v1/screening-visits/:id/advance` `{toStation?, result?, holdReasonCode?, nextStep?}` | rounds.read / screening.run |
| `GET /v1/rounds/:id/planning?date=`, `PUT /v1/rounds/:id/planning` (move: caseId/patientId, date, table, index), `PATCH /v1/cases/:id` (procedures, adjustment, status) | rounds.read / planning.manage |
| `GET /v1/rounds/:id/daily-plan?date=` | rounds.read |
| `GET/POST /v1/rounds/:id/documents`, `DELETE /v1/round-documents/:id` | rounds.read / rounds.manage |

## Tasks

- [x] Tables + migrations; `spec.md` §7.5.
- [x] `computeSchedule` + tests.
- [x] Module `rounds` (setup, stations, durations, candidates, documents), `screening`, `planning`.
- [x] Panel: Round setup (stations drag-and-drop + arrows, reset), Screening board (columns per station, my queue, walk-in, Approve/Hold), Planning board (day tabs, table columns, ready list, drag-and-drop + arrows + "Add to…", times, overrun alert, Not operated), Daily OR plan (print, landscape letter), Documents.
- [x] Round city: "New round" and Setup ask for the city (municipality catalog, defaults to the organization's city); registration opened from a round (`/patients/new?roundId=`, linked from the walk-in dialog and from the patient list filtered by round) pre-selects that organization, country, region and municipality.
- [x] Local rounds without surgery (check-ups or data collection only): surgery dates nullable (expand migration: postgres 0012, mariadb 0009); a mission always has them, a local round has both or neither and then requires the screening day. Without surgery days the round hides Planning, Daily plan and Post-op, opens on Screening, and lists/reports date it by its screening day.
  Follow-ups: "my queue" matches station codes against the user's specialty codes (stations carry no specialty link); the Setup "Post-op follow-up" side card and "Take photo / video" on Documents are not built; the daily plan builds its day tabs from the round dates (the response lists no days).

## Acceptance criteria

1. Schedule tests pass; moving a case in the API recomputes `planned_start` of every case of that table.
2. Approving at Surgery sets `ready`; scheduling sets `scheduled`; Not operated returns to `ready` with the reason in `audit_log`.
3. Daily plan prints on one landscape letter page per table group.

## Screening section (QR cards, stations per device)

A top-level **Screening** menu entry (permission `screening.run`) for screening day, on the same `screening_visits` data as the round's Screening tab.

- **Round**: the one chosen on this device if still open, else today's screening, else the next one ahead; a selector changes it.
- **Station per device**: "Choose your station" (red until chosen) is stored in the browser's `localStorage`, never on the user: most volunteers share one `screening` user. **Supervisor** is always offered (not a circuit station, not a column) to holders of `screening.supervise`.
- **QR cards**: printed outside the system and reused round after round. `screening_visits.card_code` links a card to a patient for one round (unique per round, compared exactly, case included; nominally 12 characters, any visible ASCII 4–64 accepted). On MariaDB the unique index follows the case-insensitive collation, so two codes differing only in case cannot coexist in one round there.
- **Scan**: camera (`getUserMedia`, rear camera, permission prompt; https or localhost only) decoded with `BarcodeDetector` where available and jsQR elsewhere; a beep (Web Audio) and a vibration confirm the read; a typed code works the same. A card linked in the round opens the patient at the device's station; a free card offers to link it (search a registered patient or register a new one: `/patients/new?roundId=&card=` comes back to Screening with the card linked).
- **Dashboard**: patient × station table (cards with chips on phones): ✓ covered, ● here now, ○ pending; counters; search by name, MRN or card.
- **Station → chart section** (`round_stations.chart_section`, editable in Setup): `general` (demographics, contacts, support), `vitals` (several observations at once, General & Nutrition), `media` (photos & videos), a specialty tab, or `other`. Unset → `defaultChartSection`: registration → general, triage → vitals, htc_review → media, a station whose code is a specialty → that tab, anything else → `other`.
- **Other specialties**: a chart tab for consults of a specialty without its own tab: specialist and specialty typed (pre-filled with the user and the station name), detail as a translatable clinical note (`specialty_code = other`), in the timeline like any note.
- **Covered**: a station counts as covered when its event is finished **or** the patient already has data of its chart section saved in this round (tagged with the round, or saved after they arrived; `stationsWithData`), so saving the data finishes the station even if the cover call fails or the data came from the full chart; the screening board and patient entry are never served from cache. Saving the section also calls `POST /v1/screening-visits/:id/cover`: the station's event is finished (or a finished one recorded when the patient came out of order); a patient at that station moves to the next active station not covered; with all covered they wait for the Supervisor.
- **Supervisor**: general data, Approve / Hold (existing advance), send to any station, relink or unlink the card, open the full chart.
- **Circuit**: always offered to every device (not a round station, read-only like a guide). Scanning a card lists the patient's active stations in order: passed (green), missing (red), skipped (a required station before one already passed: red with a warning), and the next one (a skipped station first, then where the patient was sent, then the first missing required station). It saves nothing.
- **Who writes**: the `screening` role (`patients.write`, `clinical.write` without specialties, `screening.run`, `screening.record`) writes notes and vital signs of any tab while the patient's visit is in progress in a round that is not closed (`screeningGrant`); prescriptions and studies keep the specialty rule; the window stays open after Approve/Hold until the round closes, so missing stations keep being filled in.

| Method & path | Permission |
|---|---|
| `GET /v1/rounds/:id/screening/cards/:code` (404 `card_not_found`), `GET /v1/rounds/:id/screening/patients/:patientId` | screening.run |
| `POST /v1/rounds/:id/screening/arrive` `{patientId, cardCode?}` (409 `card_in_use`) | screening.run |
| `POST /v1/screening-visits/:id/cover` `{stationCode}` | screening.run |
| `PUT /v1/screening-visits/:id/card` `{cardCode \| null}` | screening.supervise |

- [x] Columns `round_stations.chart_section`, `screening_visits.card_code` (+ unique per round), `clinical_notes.specialist_name`/`specialty_label`; migrations postgres 0013 / mariadb 0010 (generation 14).
- [x] Permissions `screening.record`, `screening.supervise`; seeded role `screening`; EMR permission labels in the roles editor.
- [x] API: card link on arrival, lookup by card, patient entry, cover + next station, card relink; screening grant in `assertSpecialtyWrite`; "Other specialties" notes; isolation manifest; `test/emr-screening.test.ts`.
- [x] Panel: Screening menu, round auto-pick, station per device, QR scanner with beep, add patient with card, dashboard, station page per chart section, Supervisor panel, chart tab "Other specialties", Setup "chart section" per station.
  Follow-ups: offline use is not supported (the hospital needs network); the old round Screening tab still lets `screening.run` Approve/Hold (the Supervisor restriction is only in the new section).
