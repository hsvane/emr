/**
 * Pure Cleft Care EMR rules shared by the API (authoritative) and the panel (instant feedback):
 * age and age group, candidacy transitions, OR schedule, WhatsApp templates and opt-out.
 * No I/O here; everything is unit-tested in `test/emr-logic.test.ts`.
 */

// --- age -----------------------------------------------------------------------------------

export const AGE_GROUPS = ['newborn', 'infant', 'child', 'adolescent', 'adult'] as const;
export type AgeGroup = (typeof AGE_GROUPS)[number];

export interface Age {
  years: number;
  months: number;
  days: number;
  /** Whole months since birth, used by protocol windows. */
  totalMonths: number;
  totalDays: number;
}

function parseIsoDate(value: string): { y: number; m: number; d: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error(`invalid date ${value}`);
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

/** `YYYY-MM-DD` of `date` in UTC. */
export function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Calendar age at `on` (both `YYYY-MM-DD`). */
export function ageOn(birthDate: string, on: string): Age {
  const b = parseIsoDate(birthDate);
  const o = parseIsoDate(on);
  let years = o.y - b.y;
  let months = o.m - b.m;
  let days = o.d - b.d;
  if (days < 0) {
    months -= 1;
    // Days in the month before `on`.
    days += new Date(Date.UTC(o.y, o.m - 1, 0)).getUTCDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  const totalDays = Math.floor(
    (Date.UTC(o.y, o.m - 1, o.d) - Date.UTC(b.y, b.m - 1, b.d)) / 86_400_000,
  );
  return { years, months, days, totalMonths: years * 12 + months, totalDays };
}

/** Newborn < 29 days · Infant < 1 y · Child 1–11 · Adolescent 12–17 · Adult ≥ 18. */
export function ageGroup(age: Age): AgeGroup {
  if (age.totalDays < 29) return 'newborn';
  if (age.years < 1) return 'infant';
  if (age.years < 12) return 'child';
  if (age.years < 18) return 'adolescent';
  return 'adult';
}

export function isMinor(birthDate: string, on: string): boolean {
  return ageOn(birthDate, on).years < 18;
}

// --- candidacy -----------------------------------------------------------------------------

export const CANDIDACY_STATUSES = [
  'candidate',
  'on_hold',
  'ready',
  'scheduled',
  'operated',
] as const;
export type CandidacyStatus = (typeof CANDIDACY_STATUSES)[number];

const TRANSITIONS: Record<CandidacyStatus, readonly CandidacyStatus[]> = {
  candidate: ['on_hold', 'ready'],
  on_hold: ['ready', 'candidate'],
  ready: ['on_hold', 'scheduled', 'candidate'],
  scheduled: ['ready', 'on_hold', 'operated'],
  // A new procedure (palate after lip, bone graft…) starts a new candidacy.
  operated: ['candidate', 'ready', 'on_hold'],
};

export function canTransition(from: CandidacyStatus, to: CandidacyStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

// --- OR schedule ---------------------------------------------------------------------------

/** `HH:MM` → minutes since midnight. */
export function parseTime(value: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error(`invalid time ${value}`);
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Minutes since midnight → `HH:MM` (may exceed 24 h only in pathological boards). */
export function formatTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export interface ScheduleInput {
  id: string;
  durationMinutes: number;
}

export interface ScheduledCase {
  id: string;
  start: string;
  end: string;
  /** The case ends after the round's close time. */
  overrun: boolean;
}

/**
 * Times of the cases of one table on one day, in board order (product SPEC §11): the first starts
 * at `firstCaseTime`; each next one starts after the previous end plus `turnoverMinutes`.
 */
export function computeSchedule(
  cases: readonly ScheduleInput[],
  options: { firstCaseTime: string; closeTime: string; turnoverMinutes: number },
): ScheduledCase[] {
  const close = parseTime(options.closeTime);
  let cursor = parseTime(options.firstCaseTime);
  return cases.map((item, index) => {
    if (index > 0) cursor += options.turnoverMinutes;
    const start = cursor;
    const end = start + Math.max(0, item.durationMinutes);
    cursor = end;
    return { id: item.id, start: formatTime(start), end: formatTime(end), overrun: end > close };
  });
}

/** Case duration: sum of the procedure minutes; add-ons may be 0 (product SPEC §11). */
export function caseDuration(procedureMinutes: readonly number[]): number {
  return procedureMinutes.reduce((sum, minutes) => sum + Math.max(0, minutes), 0);
}

// --- WhatsApp ------------------------------------------------------------------------------

export const TEMPLATE_VARIABLES = ['patient', 'guardian', 'date', 'time', 'hospital'] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

/** Replaces `{patient}`, `{guardian}`, … ; unknown or missing variables stay as typed. */
export function renderTemplate(
  body: string,
  values: Partial<Record<TemplateVariable, string>>,
): string {
  return body.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = (values as Record<string, string | undefined>)[name];
    return value === undefined || value === '' ? whole : value;
  });
}

/** Variables a template uses that are not in `TEMPLATE_VARIABLES`. */
export function unknownTemplateVariables(body: string): string[] {
  const found = [...body.matchAll(/\{(\w+)\}/g)].map((match) => match[1] as string);
  return [
    ...new Set(found.filter((name) => !(TEMPLATE_VARIABLES as readonly string[]).includes(name))),
  ];
}

export const OPT_OUT_KEYWORD = 'BAJA';

/** An inbound message is an opt-out when, trimmed and without accents or punctuation, it is "BAJA". */
export function isOptOut(body: string): boolean {
  const normalized = body
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .trim()
    .toUpperCase();
  return normalized === OPT_OUT_KEYWORD;
}

/**
 * Delay in ms before message `index` (0-based) of a sender limited to `rateMessages` every
 * `rateSeconds`, plus a jitter drawn by `random()` in [jitterMinS, jitterMaxS]. Messages are
 * spread evenly over the window so a burst never exceeds the limit.
 */
export function sendDelayMs(
  options: { rateMessages: number; rateSeconds: number; jitterMinS: number; jitterMaxS: number },
  random: () => number = Math.random,
): number {
  const spacing = (options.rateSeconds * 1000) / Math.max(1, options.rateMessages);
  const low = Math.min(options.jitterMinS, options.jitterMaxS);
  const high = Math.max(options.jitterMinS, options.jitterMaxS);
  const jitter = (low + (high - low) * random()) * 1000;
  return Math.round(spacing + jitter);
}

/** Round-robin variant for the n-th message of a campaign. */
export function pickVariant<T>(variants: readonly T[], index: number): T {
  if (variants.length === 0) throw new Error('template has no variants');
  return variants[index % variants.length] as T;
}

// --- protocols -----------------------------------------------------------------------------

export interface ProtocolStepWindow {
  stepCode: string;
  ageFromMonths: number;
  ageToMonths: number;
}

export type ProtocolState = 'upcoming' | 'due' | 'overdue' | 'future';

/**
 * Where a patient of `ageMonths` stands for a step: `due` inside the window, `upcoming` when it
 * opens within `leadMonths`, `overdue` after it, `future` otherwise.
 */
export function protocolState(
  step: ProtocolStepWindow,
  ageMonths: number,
  leadMonths = 2,
): ProtocolState {
  if (ageMonths > step.ageToMonths) return 'overdue';
  if (ageMonths >= step.ageFromMonths) return 'due';
  if (ageMonths >= step.ageFromMonths - leadMonths) return 'upcoming';
  return 'future';
}

// --- screening section (plan/16 "Screening section") ----------------------------------------

/** Pseudo-specialty of clinical notes from a specialty without its own chart tab. */
export const OTHER_SPECIALTY = 'other';

/**
 * Chart section a screening station opens, besides a specialty code: demographics, vital
 * signs, photos & videos, or "Other specialties" (a free-text specialist and specialty).
 */
export const FIXED_CHART_SECTIONS = ['general', 'vitals', 'media', OTHER_SPECIALTY] as const;
export type FixedChartSection = (typeof FIXED_CHART_SECTIONS)[number];

/** Built-in station codes whose section is not a specialty tab. */
const STATION_SECTIONS: Record<string, FixedChartSection> = {
  registration: 'general',
  triage: 'vitals',
  htc_review: 'media',
};

/**
 * Section of a station without an explicit one: the built-in mapping, else the specialty with
 * the same code, else "Other specialties".
 */
export function defaultChartSection(
  stationCode: string,
  specialtyCodes: readonly string[],
): string {
  return (
    STATION_SECTIONS[stationCode] ??
    (specialtyCodes.includes(stationCode) ? stationCode : OTHER_SPECIALTY)
  );
}

/** Specialty a section writes under (vital signs are recorded as General & Nutrition). */
export function sectionSpecialty(section: string): string | null {
  if (section === 'vitals') return 'general_nutrition';
  if (section === 'general' || section === 'media') return null;
  return section;
}

/**
 * QR card codes are printed outside the system (nominally 12 characters) and compared exactly,
 * case included; any visible ASCII is accepted so a different printer does not lock anyone out.
 */
export const CARD_CODE_PATTERN = '^[\x21-\x7E]{4,64}$';

export function normalizeCardCode(raw: string): string {
  return raw.trim();
}
