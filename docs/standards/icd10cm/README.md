# ICD-10-CM FY2027 — codes in CSV

Extracted from `icd10cm_tabular_2027.xml` (CMS, in force since 2026-10-01).

| File | Content |
|---|---|
| `icd10cm_2027_codes.csv` | All codes and categories of the tabular list (47,025 rows) |
| `icd10cm_2027_cleft_program_subset.csv` | Subset useful for the program: clefts (Q35–Q37), other facial malformations, malnutrition, anemia, respiratory infections, gastroenteritis, ear/hearing, speech, dentistry, aftercare and postoperative complications (449 rows) |

Columns: `code` · `description` (English) · `billable` (Y = final usable code) · `chapter` · `chapter_description` · `needs_7th_char`.

Notes:
- `billable = N` on categories with subcodes and on codes that require a **seventh character** (`needs_7th_char = Y`, mostly injuries and complications of chapter 19). The XML defines those seventh characters separately (`sevenChrDef`) and they are not expanded here; if needed, generate them from the original XML.
- For diagnosis search, it is advisable to load all of `icd10cm_2027_codes.csv` into `icd10_codes` and show the program subset first.

## Spanish descriptions — `cie10es_2026_descriptions.csv`

Columns: `code` · `description_es`. 46,492 of the 47,025 codes (98.9 %).

- Source: **CIE-10-ES Diagnósticos, 6ª edición (2026)**, the official Spanish translation of ICD-10-CM by Spain's Ministerio de Sanidad (Unidad Técnica de Codificación CIE-10-ES), file `Diagnosticos_Tabla_Referencia_CIE10ES_2026.xlsx`, sheet "ES2026 Completa + Marcadores" (version 1.0, dated 2025-05-22), downloaded 2026-12-05 from https://www.sanidad.gob.es/estadEstudios/estadisticas/normalizacion/home.htm. Original work: ICD-10-CM © NCHS.
- Reuse: the site's legal notice (https://www.sanidad.gob.es/avisoLegal/home.htm) authorises reproduction, modification and distribution, commercial or not, provided the source and the date of its last update are cited and the content is not distorted. The descriptions are copied as published (whitespace trimmed only).
- Only the codes of `icd10cm_2027_codes.csv` are kept. The 533 missing ones are codes added in ICD-10-CM FY2026–FY2027 after the Spanish edition; they show the English description until a new CIE-10-ES edition (or a physician-reviewed translation) adds them. To refresh: extract columns A (`Código`) and B (`Descripción`) of that sheet for the codes of the English CSV, then ship a migration that sets `search_text = ''` on `icd10_codes`: after migrating, `backfillIcd10Spanish` (run by the migrator and the seed) rewrites every row with an empty `search_text`.
- Search (`GET /v1/icd10`) matches every word of the query in either language, accents and case ignored, through `icd10_codes.search_text` (`foldForSearch` in `packages/db/src/search-text.ts`).
