/**
 * Cleft Care EMR reference seed (plan/14): translated catalogs from
 * `seed-data/reference-data.json`, the ACPA-based default protocol, and the ICD-10-CM FY2027
 * catalog from `docs/standards/icd10cm/` with the CIE-10-ES Spanish descriptions. Insert-if-missing, like the rest of the seed: running it
 * again after an operator edited a label keeps the edit.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { and, count, eq, isNull } from 'drizzle-orm';
import type { Logger } from 'pino';

import { REPO_ROOT } from '@mjolnir/config';

import { DB_PACKAGE_ROOT } from '../env.js';
import { newId } from '../ids.js';
import { icd10SearchText } from '../search-text.js';
import { catalogEntries, icd10Codes } from '../schema/tenant/emr-orgs.js';
import { protocolSteps } from '../schema/tenant/emr-postop.js';
import type { Db } from '../types.js';

type Labels = Record<string, string>;

interface ReferenceData {
  specialties: { code: string; label: Labels }[];
  hold_reasons: { code: string; system: string; label: Labels }[];
  procedures: {
    code: string;
    default_minutes: number;
    is_addon?: boolean;
    confirmed?: boolean;
    label: Labels;
  }[];
  screening_station_defaults: {
    code: string;
    kind: string;
    mission_only?: boolean;
    label: Labels;
  }[];
  photo_views: { code: string; label: Labels }[];
  round_document_categories: { code: string; label: Labels }[];
  relationship_types_hl7_rolecode: Record<string, Labels>;
  regions_iso3166_2: Record<string, Record<string, string>>;
  municipalities_sample: Record<string, string[]>;
  protocol_acpa_reference: { step: string; age_months: [number, number]; specialty: string }[];
}

export interface SeedEntry {
  catalog: string;
  code: string;
  labels: Labels;
  sort: number;
  meta: Record<string, unknown> | null;
}

/** Not in the handoff reference data; proposals from product SPEC §11 and §13, to be confirmed. */
const NOT_OPERATED_REASONS: [string, Labels][] = [
  ['ate_before_surgery', { en: 'Ate before surgery', es: 'Comió antes de la cirugía' }],
  ['sick', { en: 'Sick on the day', es: 'Enfermo el día de la cirugía' }],
  ['anesthesia_risk', { en: 'Anesthesia risk', es: 'Riesgo anestésico' }],
  ['no_show', { en: 'Did not come', es: 'No se presentó' }],
  ['time', { en: 'Out of OR time', es: 'Sin tiempo de quirófano' }],
  ['other', { en: 'Other (specify)', es: 'Otro (especificar)' }],
];

const STUDY_TYPES: [string, Labels][] = [
  ['xray', { en: 'X-ray', es: 'Radiografía' }],
  ['cbct', { en: 'CBCT / tomography', es: 'Tomografía / CBCT' }],
  ['audiometry', { en: 'Audiometry', es: 'Audiometría' }],
  ['nasoendoscopy', { en: 'Nasoendoscopy', es: 'Nasoendoscopía' }],
  ['lab', { en: 'Laboratory', es: 'Laboratorio' }],
  ['echocardiogram', { en: 'Echocardiogram', es: 'Ecocardiograma' }],
  ['other', { en: 'Other', es: 'Otro' }],
];

const PROTOCOL_LABELS: Record<string, Labels> = {
  newborn_team_evaluation: { en: 'Newborn team evaluation', es: 'Evaluación del equipo al nacer' },
  feeding_nutrition: {
    en: 'Feeding and nutrition follow-up',
    es: 'Seguimiento de alimentación y nutrición',
  },
  cheiloplasty: { en: 'Cheiloplasty (lip repair)', es: 'Queiloplastia (cierre de labio)' },
  palatoplasty: { en: 'Palatoplasty (palate repair)', es: 'Palatoplastia (cierre de paladar)' },
  speech_hearing_evaluation: {
    en: 'Speech and hearing evaluation',
    es: 'Evaluación de habla y audición',
  },
  alveolar_bone_graft: { en: 'Alveolar bone graft', es: 'Injerto óseo alveolar' },
  orthodontics: { en: 'Orthodontics', es: 'Ortodoncia' },
};

/** Lowercase ASCII slug for municipality codes (`BO-S-santa-cruz-de-la-sierra`). */
export function slug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function municipalityCode(region: string, name: string): string {
  return `${region}-${slug(name)}`;
}

export function loadReferenceData(): ReferenceData {
  return JSON.parse(
    readFileSync(resolve(DB_PACKAGE_ROOT, 'seed-data/reference-data.json'), 'utf8'),
  ) as ReferenceData;
}

/** Every global catalog row the reference data defines, in display order. */
export function referenceEntries(data: ReferenceData = loadReferenceData()): SeedEntry[] {
  const out: SeedEntry[] = [];
  const add = (
    catalog: string,
    code: string,
    labels: Labels,
    meta: Record<string, unknown> | null = null,
  ) =>
    out.push({
      catalog,
      code,
      labels,
      sort: out.filter((e) => e.catalog === catalog).length,
      meta,
    });
  for (const s of data.specialties) add('specialty', s.code, s.label);
  for (const h of data.hold_reasons) add('hold_reason', h.code, h.label, { system: h.system });
  for (const p of data.procedures) {
    add('procedure', p.code, p.label, {
      defaultMinutes: p.default_minutes,
      isAddon: p.is_addon ?? false,
      // Durations are placeholders except palatoplasty (product SPEC §22).
      confirmed: p.confirmed ?? false,
    });
  }
  for (const s of data.screening_station_defaults) {
    add('screening_station', s.code, s.label, {
      kind: s.kind,
      missionOnly: s.mission_only ?? false,
    });
  }
  for (const v of data.photo_views) add('photo_view', v.code, v.label);
  for (const c of data.round_document_categories) add('document_category', c.code, c.label);
  for (const [code, labels] of Object.entries(data.relationship_types_hl7_rolecode)) {
    add('relationship', code, labels);
  }
  for (const [country, regions] of Object.entries(data.regions_iso3166_2)) {
    for (const [code, name] of Object.entries(regions))
      add('region', code, { en: name, es: name }, { country });
  }
  for (const [region, names] of Object.entries(data.municipalities_sample)) {
    for (const name of names) {
      add('municipality', municipalityCode(region, name), { en: name, es: name }, { region });
    }
  }
  for (const [code, labels] of NOT_OPERATED_REASONS) add('not_operated_reason', code, labels);
  for (const [code, labels] of STUDY_TYPES) add('study_type', code, labels);
  return out;
}

async function seedCatalogs(db: Db, log: Logger): Promise<number> {
  const existing = await db
    .select({ catalog: catalogEntries.catalog, code: catalogEntries.code })
    .from(catalogEntries)
    .where(isNull(catalogEntries.organizationId));
  const have = new Set(existing.map((row) => `${row.catalog}:${row.code}`));
  const missing = referenceEntries().filter((entry) => !have.has(`${entry.catalog}:${entry.code}`));
  for (let i = 0; i < missing.length; i += 200) {
    await db.insert(catalogEntries).values(
      missing.slice(i, i + 200).map((entry) => ({
        id: newId(),
        catalog: entry.catalog,
        code: entry.code,
        organizationId: null,
        labels: entry.labels,
        sort: entry.sort,
        active: true,
        meta: entry.meta,
      })),
    );
  }
  if (missing.length > 0) log.info({ entries: missing.length }, 'EMR catalogs seeded');
  return missing.length;
}

async function seedProtocol(db: Db): Promise<void> {
  const [row] = await db
    .select({ n: count() })
    .from(protocolSteps)
    .where(isNull(protocolSteps.organizationId));
  if (Number(row?.n ?? 0) > 0) return;
  const data = loadReferenceData();
  await db.insert(protocolSteps).values(
    data.protocol_acpa_reference.map((step, index) => ({
      id: newId(),
      organizationId: null,
      cleftType: 'any',
      stepCode: step.step,
      labels: PROTOCOL_LABELS[step.step] ?? { en: step.step },
      specialtyCode: step.specialty,
      ageFromMonths: step.age_months[0],
      ageToMonths: step.age_months[1],
      procedureCode:
        step.step === 'cheiloplasty'
          ? 'cheiloplasty_unilateral'
          : ['palatoplasty', 'alveolar_bone_graft'].includes(step.step)
            ? step.step
            : null,
      sort: index,
      active: true,
    })),
  );
}

/** Minimal RFC 4180 line parser (quoted fields, doubled quotes). */
export function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i] as string;
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      out.push(field);
      field = '';
    } else field += char;
  }
  out.push(field);
  return out;
}

function readCsv(file: string): Record<string, string>[] {
  const lines = readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim());
  const header = parseCsvLine(lines[0] ?? '');
  return lines.slice(1).map((line) => {
    const cells = parseCsvLine(line);
    return Object.fromEntries(header.map((name, i) => [name, cells[i] ?? '']));
  });
}

const ICD_DIR = resolve(REPO_ROOT, 'docs/standards/icd10cm');

/** CIE-10-ES 2026 descriptions by code (`cie10es_2026_descriptions.csv`). */
function spanishDescriptions(): Map<string, string> {
  return new Map(
    readCsv(resolve(ICD_DIR, 'cie10es_2026_descriptions.csv')).map((r) => [
      r.code as string,
      (r.description_es ?? '').slice(0, 512),
    ]),
  );
}

async function seedIcd10(db: Db, log: Logger): Promise<number> {
  const [row] = await db.select({ n: count() }).from(icd10Codes);
  if (Number(row?.n ?? 0) > 0) return backfillIcd10Spanish(db, log);
  const subset = new Set(
    readCsv(resolve(ICD_DIR, 'icd10cm_2027_cleft_program_subset.csv')).map((r) => r.code),
  );
  const es = spanishDescriptions();
  const codes = readCsv(resolve(ICD_DIR, 'icd10cm_2027_codes.csv'));
  for (let i = 0; i < codes.length; i += 1000) {
    await db.insert(icd10Codes).values(
      codes.slice(i, i + 1000).map((r) => {
        const code = r.code as string;
        const descriptionEn = (r.description ?? '').slice(0, 512);
        const descriptionEs = es.get(code) ?? null;
        return {
          code,
          descriptionEn,
          descriptionEs,
          billable: r.billable === 'Y',
          chapter: Number(r.chapter) || 0,
          needs7thChar: r.needs_7th_char === 'Y',
          programSubset: subset.has(code),
          searchText: icd10SearchText(code, descriptionEn, descriptionEs),
        };
      }),
    );
  }
  log.info(
    { codes: codes.length, subset: subset.size, spanish: es.size },
    'ICD-10-CM catalog seeded',
  );
  return codes.length;
}

/**
 * Databases seeded before the Spanish descriptions existed: fill `description_es` and
 * `search_text` of the rows whose `search_text` is still empty. Runs once; afterwards no row
 * matches. Only reference data, so no audit entry (like the rest of the seed).
 */
export async function backfillIcd10Spanish(db: Db, log: Logger): Promise<number> {
  const pending = await db
    .select({ code: icd10Codes.code, descriptionEn: icd10Codes.descriptionEn })
    .from(icd10Codes)
    .where(eq(icd10Codes.searchText, ''));
  if (pending.length === 0) return 0;
  const es = spanishDescriptions();
  for (let i = 0; i < pending.length; i += 1000) {
    await db.transaction(async (tx) => {
      for (const row of pending.slice(i, i + 1000)) {
        const descriptionEs = es.get(row.code) ?? null;
        await tx
          .update(icd10Codes)
          .set({
            descriptionEs,
            searchText: icd10SearchText(row.code, row.descriptionEn, descriptionEs),
          })
          .where(eq(icd10Codes.code, row.code));
      }
    });
  }
  log.info({ codes: pending.length }, 'ICD-10-CM Spanish descriptions backfilled');
  return pending.length;
}

/** Seeds every EMR reference table of one database; safe to run repeatedly. */
export async function seedEmrReference(db: Db, log: Logger): Promise<void> {
  await seedCatalogs(db, log);
  await seedProtocol(db);
  await seedIcd10(db, log);
}

/** True when the catalog entry exists globally (used by tests). */
export async function hasGlobalEntry(db: Db, catalog: string, code: string): Promise<boolean> {
  const [row] = await db
    .select({ id: catalogEntries.id })
    .from(catalogEntries)
    .where(
      and(
        eq(catalogEntries.catalog, catalog),
        eq(catalogEntries.code, code),
        isNull(catalogEntries.organizationId),
      ),
    )
    .limit(1);
  return Boolean(row);
}
