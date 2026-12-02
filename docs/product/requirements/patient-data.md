# Patient data — requirements

Sources: handwritten notes reviewed with the client (2026-10-28) and clarifications from Hans the same day. Reference standard: HL7 FHIR **US Core 9.0.0** (USCDI v6), in `docs/standards/us-core-9.0.0/`.
Rule: the US EMR standard is always applied; when something local does not fit, it is documented below and the standard is applied anyway.

> Note 2026-11-30: the example patients in §6 were replaced by cleft lip and palate cases (see `docs/product/SPEC.md` §23). The rest of this document remains in force.

Legend: **(*)** = automatic calculation / system-generated.

## 1. Patient (FHIR `Patient`, US Core Patient profile)

The patient can be a newborn, infant, child, adolescent or adult. The age group is calculated (*) from the birth date: Newborn < 29 days · Infant < 1 year · Child 1–11 · Adolescent 12–17 · Adult ≥ 18.

| Field | Required | FHIR / US Core mapping |
|---|---|---|
| Medical record number (MRN) (*) | Yes (mandatory) | `identifier` type `MR` |
| Document (CI Bolivia / CC or TI Colombia / birth certificate / passport) | No (an infant may not have one) | additional `identifier` with its per-country `system` |
| First name, middle name, paternal surname, maternal surname | First name + paternal surname | `name.given`, `name.family` (+ extensions `humanname-fathers-family` / `humanname-mothers-family`) |
| Name to use, suffix, previous name | No | `name.use`, `name.suffix`, `name.period` (Additional USCDI) |
| Birth date → Age (*) | Yes | `birthDate` (Must Support) |
| Sex (Female / Male / Unknown) | Yes | US Core Individual Sex extension (SNOMED) |
| Phone | No: the patient may not have one | `telecom` system=phone |
| Email | No: the patient may not have one | `telecom` system=email |
| Preferred language / needs interpreter | No | `communication.language` + `preferred`; Interpreter Needed extension |
| Race, ethnicity, indigenous people | No | US Core Race / Ethnicity / Tribal Affiliation extensions |
| Occupation | No | US Core Observation Occupation |
| Blood type | No | `Observation` LOINC 882-1 (not `Patient` data) |
| Insurance: type, insurer, member number, expiration date, relationship to the subscriber | No | US Core `Coverage` (`period.end` = expiration) |
| Profile photo | No | `photo` |
| Notes | No | — |
| Date of death | No | `deceasedDateTime` (Additional USCDI) |

## 2. Contacts / relatives (FHIR `RelatedPerson`, US Core RelatedPerson profile)

People with a family relationship or legal bond. A patient can have several contacts.

- **Required**: relationship and name (US Core requires at least one of the two; the system asks for both).
- **Must Support**: relationship, name, phone, address.
- **Flags per contact**: Legal guardian · Emergency contact · Lives with patient · Same address as patient.
- **Business rule**: if the patient is under 18 years old, they must have **at least one contact marked as legal guardian** in order to save.
- **Contact rule**: if the patient has neither phone nor email, at least one contact must have a phone (warning, not blocking).

Relationships (HL7 v3 RoleCode, value set "Personal And Legal Relationship Role Type"):
Mother `MTH` · Father `FTH` · Legal guardian `GUARD` · Grandmother `GRMTH` · Grandfather `GRFTH` · Aunt `AUNT` · Uncle `UNCLE` · Sister `SIS` · Brother `BRO` · Stepmother `STPMTH` · Stepfather `STPFTH` · Foster parent `FOSTER`¹ · Spouse `SPS` · Domestic partner `DOMPART` · Daughter `DAUC` · Son `SONC` · Cousin `COUSN` · Other family member `FAMMEMB` · Friend `FRND` · Neighbor `NBOR`
¹ Confirm the exact code for *foster parent* against the VSAC value set before implementing.

"Guardian" can be a relative: the real relationship is recorded (e.g. Grandmother) and *Legal guardian* is flagged. `GUARD` is used only when the guardian is not a relative.

## 3. Address (`Patient.address`)

- **Country**: by default the country of the registering user; can be changed.
- **State / department**: list according to the country, with ISO 3166-2 codes.
- City or municipality, street and number, neighborhood or community with reference, postal code (optional).
- For testing: **Bolivia** and **Colombia**.

Bolivia (9): Beni BO-B · Chuquisaca BO-H · Cochabamba BO-C · La Paz BO-L · Oruro BO-O · Pando BO-N · Potosí BO-P · Santa Cruz BO-S · Tarija BO-T

Colombia (32 departments + Bogotá D.C.): Amazonas CO-AMA · Antioquia CO-ANT · Arauca CO-ARA · Atlántico CO-ATL · Bogotá D.C. CO-DC · Bolívar CO-BOL · Boyacá CO-BOY · Caldas CO-CAL · Caquetá CO-CAQ · Casanare CO-CAS · Cauca CO-CAU · Cesar CO-CES · Chocó CO-CHO · Córdoba CO-COR · Cundinamarca CO-CUN · Guainía CO-GUA · Guaviare CO-GUV · Huila CO-HUI · La Guajira CO-LAG · Magdalena CO-MAG · Meta CO-MET · Nariño CO-NAR · Norte de Santander CO-NSA · Putumayo CO-PUT · Quindío CO-QUI · Risaralda CO-RIS · San Andrés, Providencia y Santa Catalina CO-SAP · Santander CO-SAN · Sucre CO-SUC · Tolima CO-TOL · Valle del Cauca CO-VAC · Vaupés CO-VAU · Vichada CO-VID

## 4. Diagnoses, history and appointments

- Diagnoses with status **Pending · Active · Resolved** and notes/description. Mapping: Pending → `verificationStatus = provisional`; Active → `clinicalStatus = active`; Resolved → `clinicalStatus = resolved`.
- Medical history: extra entries (date, notes) and appointments (date (*), time, professional, reason, notes, external clinical tests, prescription, files).
- The files of each appointment are automatically (*) added to the patient's **Attachments**.
- Baseline conditions.
- **Audit**: every change to any record stores who, when and the previous value (FHIR `Provenance`).

## 5. Differences from the standard (the standard is applied)

1. **Two surnames**: FHIR has a single `name.family`. The full surname is stored ("Choque Mamani") and each surname in the HL7 extensions `humanname-fathers-family` / `humanname-mothers-family`.
2. **Race and ethnicity**: US Core uses OMB/CDC categories designed for the USA ("Hispanic or Latino", etc.), which do not describe the Bolivian or Colombian population well. They are included as optional, with "Not asked" and "Asked but declined".
3. **Tribal affiliation**: the US Core value set lists tribes recognized in the USA; the indigenous peoples of Bolivia and Colombia (Guaraní, Quechua, Aymara, Wayuu…) are not in it. It is stored as free text in the same extension. If ONC certification is required, review.
4. **State / department**: US Core asks for 2-letter USPS codes for the USA and recommends ISO 3166-2 outside the USA; ISO 3166-2 is used.
5. **Address**: Project US@ (US address format) is mandatory only for US-certified systems. For Bolivia and Colombia, the field "neighborhood / community and reference" is added, common in areas without street numbering.
6. **Blood type**: it is not demographic data in USCDI; it is stored as an `Observation` and shown in the header.
7. **Age**: calculated when displayed, not stored (FHIR has no age field).
8. **CI as identifier**: the mandatory identifier is the MRN assigned by the system; the CI is secondary, because infants do not have one and US Core discourages using national documents as the primary identifier.

## 6. Example data for the design

Replaced by the cleft cases in `docs/product/SPEC.md` §23 (2026-11-30). The example z-scores are approximate; in the system they are calculated with the WHO tables.

## Pending confirmation with the client

- "Basic data" from the notes: assumed to be first names, surnames, sex and language.
- Appointment date with (*): assumed that the system proposes the current date.
- Whether US ONC certification is pursued (affects points 3 and 5).
