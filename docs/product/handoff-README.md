This is the original handoff note, kept for history. The files have been integrated at these paths: `docs/product/SPEC.md`, `docs/product/DATA-MODEL.md`, `docs/product/ROADMAP.md`, `docs/product/requirements/patient-data.md`, `docs/standards/`, `design/`, `packages/db/seed-data/reference-data.json`, `packages/i18n/glossary-en-es.json`.

# Cleft Care EMR — handoff package for development

Rotary Club Sirari + Healing the Children Southeast · Globalnexo · 2026-11-30

Everything needed to start building the system on the platform in this repository (internal codename **Mjolnir**: Fastify + TypeScript API and worker, React + TypeScript admin panel, Drizzle, Postgres or MariaDB).

## How to use it

1. Copy the contents of this folder into the root of the repository created from the platform.
2. **`CLAUDE.md`**: merge it with the platform's CLAUDE.md if one already exists (add this one's sections at the end).
3. Open the project in VS Code with Claude Code and ask: *"Read CLAUDE.md and docs/, and propose the Phase 0 plan from the ROADMAP"*.

## Contents

| Path | What it is |
|---|---|
| `CLAUDE.md` (merged into the root `CLAUDE.md`) | Instructions for Claude Code: stack, product rules, what not to reimplement from the platform |
| `docs/product/SPEC.md` | Complete functional specification (v2) |
| `docs/product/DATA-MODEL.md` | Proposed data model (Postgres or MariaDB), with FHIR mapping |
| `docs/product/ROADMAP.md` | Development phases; priorities for the January 2027 mission |
| `docs/product/requirements/patient-data.md` | Patient and contact fields, rules and differences from US Core |
| `docs/standards/` | Standards index, US Core 9.0.0 in Markdown and ICD-10-CM 2027 in CSV |
| `design/EMR-System-Wireframe-v2.html` | Navigable wireframe of the 9 screens, EN/ES |
| `design/source/` | Screen sources (reference) |
| `design/assets/` | White HTC and Rotary logos |
| `packages/i18n/glossary-en-es.json` | EN→ES glossary with the wireframe texts, base for react-i18next |
| `packages/db/seed-data/reference-data.json` | Initial catalogs for the seed |

## Known pending items
Accountability for funds (accounting) · HTC daily plan example · real durations per procedure · ONC certification yes/no · ICHOM dictionary · USCDI v6 · Spanish PAHO CIE-10 · Post-op, Reports and Admin screens.
