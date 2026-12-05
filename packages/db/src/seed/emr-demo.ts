/**
 * Development demo data (plan/14, product SPEC §23): the organizations of the pilot and the four
 * invented patients of the product spec, plus the January 2027 mission with its candidates.
 * Never real patient data. Idempotent: does nothing when the `SIR` organization exists.
 * Run with `pnpm seed:demo` (single-tenant mode, system database).
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { Logger } from 'pino';

import { newId } from '../ids.js';
import { catalogEntries, organizationLinks, organizations } from '../schema/tenant/emr-orgs.js';
import {
  candidacyEvents,
  nextSteps,
  patientConditions,
  patientContacts,
  patients,
} from '../schema/tenant/emr-patients.js';
import { roundCandidates, roundStations, surgeryRounds } from '../schema/tenant/emr-rounds.js';
import type { Db } from '../types.js';

type Status = 'candidate' | 'on_hold' | 'ready' | 'scheduled' | 'operated';

interface DemoPatient {
  givenNames: string;
  fatherFamily: string;
  motherFamily: string | null;
  ageMonths: number;
  sex: 'female' | 'male';
  regionCode: string;
  municipalityCode: string;
  cleft: { code: string; side: 'left' | 'right' | 'bilateral' | null };
  status: Status;
  holdReasonCode?: string;
  support?: { lodging?: boolean; transport?: boolean; financial?: boolean };
  contacts: { relationshipCode: string; name: string; phone: string | null; guardian: boolean }[];
  nextStep: { what: string; specialtyCode: string; dueInDays: number };
  round?: 'preloaded' | 'walk_in';
}

const SANTA_CRUZ = 'BO-S-santa-cruz-de-la-sierra';

/** SPEC §23, verbatim where it gives a value; the rest (phones, due dates) is filler. */
const DEMO_PATIENTS: DemoPatient[] = [
  {
    givenNames: 'Mateo Alejandro',
    fatherFamily: 'Choque',
    motherFamily: 'Mamani',
    ageMonths: 6,
    sex: 'male',
    regionCode: 'BO-S',
    municipalityCode: SANTA_CRUZ,
    cleft: { code: 'Q37.5', side: 'left' },
    status: 'on_hold',
    holdReasonCode: 'E44.0',
    support: { transport: true },
    contacts: [
      { relationshipCode: 'MTH', name: 'Rosa Mamani', phone: '+59170000001', guardian: true },
      { relationshipCode: 'FTH', name: 'Juan Choque', phone: '+59170000002', guardian: true },
    ],
    nextStep: {
      what: 'Nutritional recovery follow-up',
      specialtyCode: 'general_nutrition',
      dueInDays: 21,
    },
  },
  {
    givenNames: 'Valentina',
    fatherFamily: 'Rojas',
    motherFamily: 'Flores',
    ageMonths: 11,
    sex: 'female',
    regionCode: 'BO-S',
    municipalityCode: 'BO-S-montero',
    cleft: { code: 'Q35.5', side: null },
    status: 'ready',
    contacts: [
      { relationshipCode: 'MTH', name: 'Carmen Flores', phone: '+59170000003', guardian: true },
    ],
    nextStep: {
      what: 'Palatoplasty — January 2027 mission',
      specialtyCode: 'surgery',
      dueInDays: 45,
    },
    round: 'preloaded',
  },
  {
    givenNames: 'Santiago',
    fatherFamily: 'Mamani',
    motherFamily: 'Cruz',
    ageMonths: 9 * 12 + 2,
    sex: 'male',
    regionCode: 'BO-C',
    municipalityCode: 'BO-C-cochabamba',
    cleft: { code: 'Q37.5', side: 'left' },
    status: 'operated',
    support: { lodging: true, financial: true },
    contacts: [
      { relationshipCode: 'MTH', name: 'Teresa Cruz', phone: '+59170000004', guardian: true },
    ],
    nextStep: { what: 'Alveolar bone graft evaluation', specialtyCode: 'surgery', dueInDays: 60 },
  },
  {
    givenNames: 'Camila',
    fatherFamily: 'Vargas',
    motherFamily: null,
    ageMonths: 4,
    sex: 'female',
    regionCode: 'BO-S',
    municipalityCode: SANTA_CRUZ,
    cleft: { code: 'Q36.9', side: null },
    status: 'candidate',
    // "No phone" (SPEC §23): the guardian is recorded without one; a warning, never a block.
    contacts: [{ relationshipCode: 'MTH', name: 'Lucía Vargas', phone: null, guardian: true }],
    nextStep: {
      what: 'Screening at the January 2027 mission',
      specialtyCode: 'surgery',
      dueInDays: 40,
    },
    round: 'walk_in',
  },
];

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function monthsAgo(months: number, now: Date): string {
  const date = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, Math.min(now.getUTCDate(), 28)),
  );
  return isoDay(date);
}

function inDays(days: number, now: Date): string {
  return isoDay(new Date(now.getTime() + days * 86_400_000));
}

/** Seeds the demo into one database; returns false when it was already there. */
export async function seedEmrDemo(db: Db, log: Logger, now = new Date()): Promise<boolean> {
  const [existing] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.mrnPrefix, 'SIR'))
    .limit(1);
  if (existing) {
    log.info('EMR demo already present');
    return false;
  }
  const rotary = newId();
  const htc = newId();
  await db.insert(organizations).values([
    {
      id: rotary,
      name: 'Rotary Club Sirari',
      kind: 'local',
      country: 'BO',
      cityMunicipalityCode: SANTA_CRUZ,
      timezone: 'America/La_Paz',
      defaultLocale: 'es',
      mrnPrefix: 'SIR',
      active: true,
    },
    {
      id: htc,
      name: 'Healing the Children Southeast',
      kind: 'partner',
      country: 'US',
      cityMunicipalityCode: null,
      timezone: 'America/New_York',
      defaultLocale: 'en',
      mrnPrefix: 'HTC',
      active: true,
    },
  ]);
  await db.insert(organizationLinks).values({ partnerOrgId: htc, localOrgId: rotary });

  const roundId = newId();
  await db.insert(surgeryRounds).values({
    id: roundId,
    organizationId: rotary,
    partnerOrgId: htc,
    type: 'mission',
    name: 'HTC mission — January 2027',
    hospital: 'Hospital de Niños Dr. Mario Ortiz Suárez',
    cityMunicipalityCode: SANTA_CRUZ,
    screeningDate: '2027-01-10',
    surgeryStartDate: '2027-01-11',
    surgeryEndDate: '2027-01-15',
    tablesCount: 3,
    firstCaseTime: '07:30',
    closeTime: '17:00',
    turnoverMinutes: 10,
    status: 'planning',
  });
  const stations = await db
    .select()
    .from(catalogEntries)
    .where(
      and(eq(catalogEntries.catalog, 'screening_station'), isNull(catalogEntries.organizationId)),
    );
  if (stations.length > 0) {
    await db.insert(roundStations).values(
      stations
        .sort((a, b) => a.sort - b.sort)
        .map((row, sort) => ({
          id: newId(),
          roundId,
          code: row.code,
          labels: row.labels,
          kind:
            (row.meta as { kind?: string } | null)?.kind === 'optional'
              ? ('optional' as const)
              : ('required' as const),
          active: true,
          sort,
          isCustom: false,
        })),
    );
  }

  const year = now.getUTCFullYear();
  for (const [index, demo] of DEMO_PATIENTS.entries()) {
    const id = newId();
    await db.insert(patients).values({
      id,
      organizationId: rotary,
      mrn: `SIR-${year}-${String(index + 1).padStart(4, '0')}`,
      givenNames: demo.givenNames,
      fatherFamily: demo.fatherFamily,
      motherFamily: demo.motherFamily,
      family: [demo.fatherFamily, demo.motherFamily].filter(Boolean).join(' '),
      birthDate: monthsAgo(demo.ageMonths, now),
      sex: demo.sex,
      preferredLocale: 'es',
      country: 'BO',
      regionCode: demo.regionCode,
      municipalityCode: demo.municipalityCode,
      needsLodging: demo.support?.lodging ?? false,
      needsTransport: demo.support?.transport ?? false,
      needsFinancial: demo.support?.financial ?? false,
      candidacyStatus: demo.status,
      holdReasonCode: demo.holdReasonCode ?? null,
    });
    await db.insert(patientConditions).values({
      id: newId(),
      organizationId: rotary,
      patientId: id,
      icd10Code: demo.cleft.code,
      side: demo.cleft.side,
      status: 'active',
      isCleftDiagnosis: true,
    });
    await db.insert(patientContacts).values(
      demo.contacts.map((contact, sort) => ({
        id: newId(),
        organizationId: rotary,
        patientId: id,
        relationshipCode: contact.relationshipCode,
        name: contact.name,
        phone: contact.phone,
        whatsapp: contact.phone !== null,
        isLegalGuardian: contact.guardian,
        sort,
      })),
    );
    await db.insert(candidacyEvents).values({
      id: newId(),
      organizationId: rotary,
      patientId: id,
      status: demo.status,
      holdReasonCode: demo.holdReasonCode ?? null,
    });
    await db.insert(nextSteps).values({
      id: newId(),
      organizationId: rotary,
      patientId: id,
      what: demo.nextStep.what,
      specialtyCode: demo.nextStep.specialtyCode,
      assigneeType: 'unassigned',
      dueDate: inDays(demo.nextStep.dueInDays, now),
      status: 'open',
      createdFrom: demo.status === 'on_hold' ? 'hold' : 'manual',
    });
    if (demo.round) {
      await db.insert(roundCandidates).values({ roundId, patientId: id, source: demo.round });
    }
  }
  log.info({ patients: DEMO_PATIENTS.length }, 'EMR demo seeded');
  return true;
}
