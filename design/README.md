# UI/UX design — Cleft Care EMR v2 (Cleft care)

- **`EMR-System-Wireframe-v2.html`**: single-file navigable prototype. Open it in any browser. Top bar with the 9 screens, Previous/Next buttons and an **EN/ES** selector (`?lang=es` in the URL opens it in Spanish; `#Planning` opens a screen directly). All data is invented.
- **`source/`**: sources of each screen in the Claude Design canvas format (`.dc.html`) and `canvas.json`. They serve as a reference for structure, texts and demo logic (`renderVals()`); they do not open by themselves in the browser.
- **`assets/`**: white Healing the Children and Rotary logos (for dark backgrounds).
- Original canvas (editable): https://claude.ai/artifact/MgUKH9dCnT2PNfPBhjFc9w

## Screens
1. Sign in & roles (Specialist, Data & registration, Partner team, Org admin) + language selector
2. Patients · smart lists
3. Patient chart: fixed side card + tabs per specialty + Studies + Prescriptions + Photos & videos
4. Screening board (Sunday, by stations; walk-ins; Approve / Hold)
5. Surgery planning (drag & drop, automatic times, Not operated)
6. Surgery round setup (tables, schedules, turnover, standard durations, configurable stations with drag & drop, mission documents)
7. WhatsApp group message (templates, variants, send limit, preview)
8. New patient (mobile)
9. Daily OR plan (printed, landscape letter; provisional until the HTC example is received)

## Style
No design system: background #F4F6F8, primary #0B5E7E, sidebar #0F2A38, text #14202B; IBM Plex Sans / IBM Plex Mono (codes, times, MRN). Borders #D9E0E6, radii 8–12 px, touch targets ≥ 44 px.

Statuses: Candidate gray · On hold orange (#FDEBD3 / #6B2C00) · Ready green (#DDF1E4 / #1C5E35) · Operated violet (#ECE6F7 / #4B2E83) · Out of town yellow (#FFF1CC / #5C4300) · overdue red (#A4161A).

## Decisions
- Chart with side card + tabs (2026-11-30) replaces the single tab-less view of 2026-10-28.
- Each specialist sees everything and edits only their tab; the others show "View only".
- Translated notes: "Translated from Spanish · View original".
- Photos, videos and consents: suggested, never mandatory.

## Still to be diagrammed
Post-op (operative note, PACU, discharge, group review day) · Reports · Admin (users, organizations, protocols, templates, default stations) · Audit · Offline (phase 2).
