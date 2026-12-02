# Stage 16 — Surgery rounds, screening and planning (Roadmap phase 2 ★)

**Goal.** Run a mission (or local round) end to end before January 2027: setup, candidates, Sunday screening by stations, drag-and-drop OR planning with automatic times, and the printable daily OR plan.

**Depends on.** Stage 15.

**Product refs.** `docs/product/SPEC.md` §5, §10, §11, §19 · `docs/product/DATA-MODEL.md` §6 · wireframe screens 04, 05, 06, 09.

## Tables (`schema/tenant/emr-rounds.ts`)

- `surgery_rounds`: organization_id, partner_org_id, type (`mission`|`local`), name, hospital, city_municipality_code, screening_date, surgery_start_date, surgery_end_date, tables_count, first_case_time (`HH:MM`), close_time, turnover_minutes, status (`planning`|`active`|`closed`).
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
  Follow-ups: "my queue" matches station codes against the user's specialty codes (stations carry no specialty link); the Setup "Post-op follow-up" side card and "Take photo / video" on Documents are not built; the daily plan builds its day tabs from the round dates (the response lists no days).

## Acceptance criteria

1. Schedule tests pass; moving a case in the API recomputes `planned_start` of every case of that table.
2. Approving at Surgery sets `ready`; scheduling sets `scheduled`; Not operated returns to `ready` with the reason in `audit_log`.
3. Daily plan prints on one landscape letter page per table group.
