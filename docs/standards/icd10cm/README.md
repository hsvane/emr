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
- Spanish descriptions are added later (PAHO CIE-10 or a translation reviewed by a physician).
