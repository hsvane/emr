# Reference standards — Cleft Care EMR

Index of the clinical standards used by the project. Updated: 2026-11-30.

## 1. US interoperability (EMR)

| Standard | Version | In this package | Source |
|---|---|---|---|
| HL7 FHIR US Core | 9.0.0 (STU9), on FHIR R4 | `us-core-9.0.0/` (full spec in Markdown, 497 files) | https://www.hl7.org/fhir/us/core/STU9/downloads.html |
| USCDI (ASTP/ONC) | v6, July 2025 | **No**: healthit.gov returns 403 from Bolivia; download with a US VPN | https://www.healthit.gov/isp/sites/isp/files/2025-07/USCDI-Version-6-July-2025.pdf |

USCDI defines *what* minimum data a system handles; US Core defines *how* it is represented in FHIR. To get started, read `us-core-9.0.0/must-support.md`, `general-requirements.md` and `profiles-and-extensions.md`.

## 2. Diagnoses

| Standard | Version | In this package | Source |
|---|---|---|---|
| ICD-10-CM (USA, English) | FY2027, in force since 2026-10-01 | `icd10cm/` (CSV extracted from the official XML) | https://www.cms.gov/medicare/coding-billing/icd-10-codes |
| WHO/PAHO CIE-10 (Spanish) | 2018 edition, Scientific Publication 554, Vol. 1 | **No**: only exists as PDF; still to be extracted to CSV | https://www.minsa.gob.pe/reunis/data/volumen1-2018.pdf |

WHO ICD-10 (up to 4 characters) is the one used in Bolivia; ICD-10-CM extends up to 7 characters and is the US one. The system uses ICD-10-CM by default (English descriptions); Spanish descriptions are added later from the PAHO CIE-10 or a reviewed translation.

The original CMS ZIPs (tables, indexes and addenda in PDF/XML, ~120 MB) are in the project files on claude.ai; they are not included here.

## 3. Cleft care

| Reference | Use |
|---|---|
| ACPA Parameters of Care (2024) — https://acpacares.org/wp-content/uploads/2025/02/2024-ACPA_ParametersOfCare_Final.pdf | Base of the treatment protocols (configurable ages) |
| ICHOM Standard Set, Cleft Lip & Palate — dictionary: https://ichom.org/files/medical-conditions/cleft-lip-palate/cleft-lip-palate-data-dictionary.xls | Outcome measures. **Still to be downloaded** |

## Pending
- [ ] USCDI v6 PDF via VPN.
- [ ] ICHOM dictionary (Excel).
- [ ] PAHO CIE-10 to CSV (code, Spanish description, chapter).
