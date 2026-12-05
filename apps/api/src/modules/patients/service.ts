/**
 * Patient rules (plan/15, product SPEC §6–§7, patient-data §2): org scope on every read and
 * write, guardian required for minors, soft phone warning, generated MRN, candidacy transitions
 * with a coded hold reason, and the "never lose track" invariant (an active patient always keeps
 * one open next step). Every mutation is audited in its transaction.
 */
import { and, desc, eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';

import { newId, type Db } from '@mjolnir/db';
import {
  candidacyEvents,
  consents,
  externalProviders,
  observations,
  patientMedia,
  prescriptions,
  nextSteps,
  patientAllergies,
  patientConditions,
  patientContacts,
  patientIdentifiers,
  patients,
  savedLists,
  surgeryRounds,
  roundCandidates,
} from '@mjolnir/db/schema/tenant';
import {
  canTransition,
  isMinor,
  type CandidacyBody,
  type CandidacyStatus,
  type ContactsBody,
  type CreatePatientBody,
  type ExternalProvider,
  type ExternalProviderBody,
  type NextStep,
  type NextStepBody,
  type Patient,
  type PatientAllergyBody,
  type PatientChart,
  type PatientConditionBody,
  type PatientContactBody,
  type PatientIdentifierBody,
  type PatientListQuery,
  type PatientSaved,
  type PatientSummary,
  type SavedList,
  type SavedListBody,
  type UpdateNextStepBody,
  type UpdatePatientBody,
} from '@mjolnir/schemas';

import {
  actorId,
  assertFile,
  editableSpecialties,
  patientInScope,
  signFiles,
  today,
  type PatientRow,
} from './access.js';
import {
  allergiesOf,
  candidacyHistory,
  conditionsOf,
  contactsOf,
  countOpenSteps,
  findNextStep,
  findProvider,
  findSavedList,
  fullFamily,
  identifiersOf,
  insertNextStep,
  isOutOfTown,
  listPatientRows,
  nextMrn,
  nextStepsOf,
  patientRowsByIds,
  providersOf,
  savedListsOf,
  summarize,
  toNextStep,
  toPatient,
  type ConditionRow,
  type ContactRow,
} from './repository.js';
import type { RequestContext } from '../../lib/context.js';
import type { CursorCodec } from '../../lib/cursor.js';
import { t } from '../../lib/i18n.js';
import {
  assertOrgInScope,
  inScope,
  narrowScope,
  orgScope,
  scopeFilter,
} from '../../lib/org-scope.js';
import { AppError } from '../../lib/problem.js';
import { iso } from '../../lib/schemas.js';
import type { UrlDeps } from '../files/service.js';
import {
  catalogHas,
  findOrganization,
  listCatalog,
  icd10Descriptions,
  icd10Exists,
} from '../organizations/repository.js';

export const fieldError = (path: string, code: string, message = code) =>
  new AppError({ status: 422, code: 'validation_failed', errors: [{ path, code, message }] });

export async function assertCode(
  ctx: RequestContext,
  catalog: string,
  code: string,
  organizationId: string,
  path: string,
): Promise<void> {
  if (!(await catalogHas(ctx.db.read, catalog, code, organizationId))) {
    throw fieldError(path, 'unknown_code', code);
  }
}

async function assertIcd10(ctx: RequestContext, code: string, path: string): Promise<void> {
  if (!(await icd10Exists(ctx.db.read, code))) throw fieldError(path, 'unknown_code', code);
}

/** Guardian rule (minors) and contact codes; returns soft warnings. */
async function checkContacts(
  ctx: RequestContext,
  organizationId: string,
  birthDate: string,
  patientPhone: string | null | undefined,
  patientEmail: string | null | undefined,
  contacts: PatientContactBody[],
): Promise<string[]> {
  for (const [index, contact] of contacts.entries()) {
    await assertCode(
      ctx,
      'relationship',
      contact.relationshipCode,
      organizationId,
      `/body/contacts/${index}/relationshipCode`,
    );
  }
  if (isMinor(birthDate, today()) && !contacts.some((contact) => contact.isLegalGuardian)) {
    throw new AppError({ status: 422, code: 'guardian_required' });
  }
  const warnings: string[] = [];
  if (!patientPhone && !patientEmail && !contacts.some((contact) => contact.phone)) {
    warnings.push('no_phone');
  }
  return warnings;
}

async function checkNextStep(
  ctx: RequestContext,
  organizationId: string,
  step: NextStepBody,
  path: string,
): Promise<void> {
  await assertCode(ctx, 'specialty', step.specialtyCode, organizationId, `${path}/specialtyCode`);
  if (step.externalProviderId) {
    const provider = await findProvider(ctx.db.read, step.externalProviderId);
    if (!provider || provider.organizationId !== organizationId) {
      throw fieldError(`${path}/externalProviderId`, 'unknown_provider');
    }
  }
}

function stepAssignee(step: NextStepBody): {
  assigneeType: 'user' | 'external' | 'unassigned';
  assigneeUserId: string | null;
  externalProviderId: string | null;
} {
  const assigneeType =
    step.assigneeType ??
    (step.assigneeUserId ? 'user' : step.externalProviderId ? 'external' : 'unassigned');
  return {
    assigneeType,
    assigneeUserId: assigneeType === 'user' ? (step.assigneeUserId ?? null) : null,
    externalProviderId: assigneeType === 'external' ? (step.externalProviderId ?? null) : null,
  };
}

export async function addNextStep(
  ctx: RequestContext,
  tx: Db,
  patient: Pick<PatientRow, 'id' | 'organizationId'>,
  step: NextStepBody,
  createdFrom: 'hold' | 'protocol' | 'discharge' | 'manual',
): Promise<NextStep> {
  const row = await insertNextStep(tx, {
    organizationId: patient.organizationId,
    patientId: patient.id,
    what: step.what,
    specialtyCode: step.specialtyCode,
    ...stepAssignee(step),
    dueDate: step.dueDate ?? null,
    createdFrom,
    createdBy: actorId(ctx),
  });
  const dto = toNextStep(row, null, today());
  await ctx.audit({
    action: 'next_steps.create',
    entityType: 'next_step',
    entityId: row.id,
    after: dto,
  });
  return dto;
}

// --- list & read ----------------------------------------------------------------------------

export async function list(
  request: FastifyRequest,
  cursor: CursorCodec,
  urls: UrlDeps,
  query: PatientListQuery,
): Promise<{ items: PatientSummary[]; nextCursor: string | null }> {
  const ctx = request.ctx;
  const scope = narrowScope(await orgScope(ctx), query.organizationId);
  const limit = query.limit ?? 50;
  const offset = query.cursor
    ? cursor.decode(
        query.cursor,
        (v): v is { o: number } => typeof (v as { o?: unknown }).o === 'number',
      ).o
    : 0;
  const on = today();
  let roundCity: string | null | undefined;
  const roundId =
    query.roundId ?? (query.list?.startsWith('round:') ? query.list.slice(6) : undefined);
  if (roundId) {
    const [round] = await ctx.db.read
      .select()
      .from(surgeryRounds)
      .where(eq(surgeryRounds.id, roundId))
      .limit(1);
    if (!round || !inScope(await orgScope(ctx), round.organizationId))
      throw new AppError({ status: 404, code: 'not_found' });
    roundCity = round.cityMunicipalityCode;
  }
  const page = await listPatientRows(
    ctx.db.read,
    {
      scope: scopeFilter(patients.organizationId, scope),
      ...(query.list ? { list: query.list } : {}),
      ...(query.q ? { q: query.q } : {}),
      ...(query.specialty ? { specialty: query.specialty } : {}),
      ...(query.ageGroup ? { ageGroup: query.ageGroup } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.roundId ? { roundId: query.roundId } : {}),
      on,
    },
    { offset, limit },
  );
  const photos = await signFiles(
    ctx,
    urls,
    page.rows.map((row) => row.photoFileId),
  );
  const items = await summarize(ctx.db.read, page.rows, {
    on,
    photoUrls: new Map([...photos].map(([id, file]) => [id, file.url])),
    ...(roundCity !== undefined ? { cityOverride: roundCity } : {}),
  });
  return { items, nextCursor: page.more ? cursor.encode({ o: offset + limit }) : null };
}

/** Summaries of specific patients (rounds, screening, planning reuse it). */
export async function summariesOf(
  ctx: RequestContext,
  urls: UrlDeps,
  ids: string[],
  cityOverride?: string | null,
): Promise<Map<string, PatientSummary>> {
  const rows = await patientRowsByIds(ctx.db.read, ids);
  const photos = await signFiles(
    ctx,
    urls,
    rows.map((row) => row.photoFileId),
  );
  const summaries = await summarize(ctx.db.read, rows, {
    on: today(),
    photoUrls: new Map([...photos].map(([id, file]) => [id, file.url])),
    ...(cityOverride !== undefined ? { cityOverride } : {}),
  });
  return new Map(summaries.map((summary) => [summary.id, summary]));
}

async function patientDto(
  ctx: RequestContext,
  urls: UrlDeps,
  row: PatientRow,
  db: Db = ctx.db.read,
): Promise<Patient> {
  const org = await findOrganization(db, row.organizationId);
  const photos = await signFiles(ctx, urls, [row.photoFileId]);
  return toPatient(row, {
    photoUrl: row.photoFileId ? (photos.get(row.photoFileId)?.url ?? null) : null,
    outOfTown: isOutOfTown(row, org?.cityMunicipalityCode ?? null),
    on: today(),
  });
}

function contactDto(row: ContactRow) {
  return {
    id: row.id,
    relationshipCode: row.relationshipCode,
    name: row.name,
    phone: row.phone,
    whatsapp: row.whatsapp,
    email: row.email,
    isLegalGuardian: row.isLegalGuardian,
    isEmergency: row.isEmergency,
    livesWithPatient: row.livesWithPatient,
    sameAddress: row.sameAddress,
    whatsappOptedOutAt: row.whatsappOptedOutAt ? iso(row.whatsappOptedOutAt) : null,
  };
}

function conditionDto(row: ConditionRow, descriptions: Map<string, string>) {
  return {
    id: row.id,
    icd10Code: row.icd10Code,
    description: descriptions.get(row.icd10Code) ?? null,
    side: row.side,
    status: row.status,
    isCleftDiagnosis: row.isCleftDiagnosis,
    onsetDate: row.onsetDate,
    notes: row.notes,
    notesLocale: row.notesLocale,
  };
}

const STANDARD_VIEWS = ['frontal', 'profile', 'nasal_base', 'intraoral'];

export async function chart(
  request: FastifyRequest,
  urls: UrlDeps,
  id: string,
): Promise<PatientChart> {
  const ctx = request.ctx;
  const row = await patientInScope(ctx, id);
  const db = ctx.db.read;
  const on = today();
  const [
    contacts,
    identifiers,
    conditions,
    allergies,
    steps,
    meds,
    weights,
    media,
    signed,
    rounds,
    summary,
  ] = await Promise.all([
    contactsOf(db, id),
    identifiersOf(db, id),
    conditionsOf(db, id),
    allergiesOf(db, id),
    nextStepsOf(db, id, 'open'),
    db
      .select()
      .from(prescriptions)
      .where(and(eq(prescriptions.patientId, id), eq(prescriptions.status, 'active'))),
    db
      .select()
      .from(observations)
      .where(and(eq(observations.patientId, id), eq(observations.code, '29463-7')))
      .orderBy(desc(observations.effectiveAt))
      .limit(1),
    db
      .select({ view: patientMedia.viewCode, session: patientMedia.session })
      .from(patientMedia)
      .where(eq(patientMedia.patientId, id)),
    db.select({ type: consents.type }).from(consents).where(eq(consents.patientId, id)),
    db
      .select({ id: surgeryRounds.id, name: surgeryRounds.name })
      .from(roundCandidates)
      .innerJoin(surgeryRounds, eq(surgeryRounds.id, roundCandidates.roundId))
      .where(eq(roundCandidates.patientId, id)),
    summariesOf(ctx, urls, [id]),
  ]);
  const descriptions = await icd10Descriptions(
    db,
    conditions.map((c) => c.icd10Code),
    ctx.locale,
  );
  const suggestions: string[] = [];
  const views = new Set(media.map((m) => m.view).filter(Boolean));
  for (const view of STANDARD_VIEWS) if (!views.has(view)) suggestions.push(`photo:${view}`);
  const consentTypes = new Set(signed.map((c) => c.type));
  if (!consentTypes.has('photo_data_use')) suggestions.push('consent:photo_data_use');
  if (['ready', 'scheduled'].includes(row.candidacyStatus) && !consentTypes.has('surgery')) {
    suggestions.push('consent:surgery');
  }
  const editable = await editableSpecialties(
    ctx,
    id,
    (await listCatalog(db, 'specialty', row.organizationId))
      .filter((entry) => entry.active)
      .map((entry) => entry.code),
  );
  return {
    patient: await patientDto(ctx, urls, row),
    contacts: contacts.map(contactDto),
    identifiers: identifiers.map((i) => ({
      id: i.id,
      type: i.type,
      country: i.country,
      value: i.value,
    })),
    conditions: conditions.map((c) => conditionDto(c, descriptions)),
    allergies: allergies.map((a) => ({
      id: a.id,
      substance: a.substance,
      reaction: a.reaction,
      severity: a.severity,
      status: a.status,
    })),
    activeMedications: meds.map((m) => ({ id: m.id, medication: m.medication, dose: m.dose })),
    openNextSteps: steps.map((s) => toNextStep(s.step, s.assignee, on)),
    lastDone: summary.get(id)?.lastDone ?? null,
    latestWeight: weights[0]
      ? { value: weights[0].value, unit: weights[0].unit, at: iso(weights[0].effectiveAt) }
      : null,
    rounds,
    suggestions,
    editableSpecialties: editable,
    canEditDemographics: ctx.can('patients.write'),
  };
}

// --- create & update ------------------------------------------------------------------------

function contactValues(
  patient: Pick<PatientRow, 'id' | 'organizationId'>,
  contact: PatientContactBody,
  index: number,
) {
  const now = new Date();
  return {
    id: newId(),
    organizationId: patient.organizationId,
    patientId: patient.id,
    relationshipCode: contact.relationshipCode,
    name: contact.name,
    phone: contact.phone ?? null,
    whatsapp: contact.whatsapp ?? false,
    email: contact.email ?? null,
    isLegalGuardian: contact.isLegalGuardian ?? false,
    isEmergency: contact.isEmergency ?? false,
    livesWithPatient: contact.livesWithPatient ?? false,
    sameAddress: contact.sameAddress ?? false,
    whatsappOptedOutAt: null,
    sort: index,
    createdAt: now,
    updatedAt: now,
  };
}

/** Specialty preferred for the default first step: the screening circuit is led by surgery. */
const FIRST_STEP_SPECIALTY = 'surgery';

/**
 * The first next step of a patient registered without one (registration is done by non-clinical
 * staff): a screening evaluation, owned by surgery or, if the organization turned surgery off,
 * by its first active specialty. Keeps the "every active patient has an open next step" rule.
 */
async function defaultFirstStep(
  ctx: RequestContext,
  organizationId: string,
): Promise<NextStepBody> {
  const active = (await listCatalog(ctx.db.read, 'specialty', organizationId)).filter(
    (row) => row.active,
  );
  const specialty = active.find((row) => row.code === FIRST_STEP_SPECIALTY) ?? active[0];
  if (!specialty) throw new AppError({ status: 422, code: 'next_step_required' });
  return {
    what: t(ctx.locale, 'patients', 'default_next_step'),
    specialtyCode: specialty.code,
  };
}

export async function create(
  request: FastifyRequest,
  urls: UrlDeps,
  body: CreatePatientBody,
): Promise<PatientSaved> {
  const ctx = request.ctx;
  await assertOrgInScope(ctx, body.organizationId);
  const org = await findOrganization(ctx.db.read, body.organizationId);
  if (!org || !org.active) throw new AppError({ status: 404, code: 'not_found' });
  const warnings = await checkContacts(
    ctx,
    org.id,
    body.birthDate,
    body.phone,
    body.email,
    body.contacts,
  );
  if (body.birthDate > today()) throw fieldError('/body/birthDate', 'future_date');
  if (body.cleftDiagnosis)
    await assertIcd10(ctx, body.cleftDiagnosis.icd10Code, '/body/cleftDiagnosis/icd10Code');
  const firstStep = body.nextStep ?? (await defaultFirstStep(ctx, org.id));
  if (body.nextStep) await checkNextStep(ctx, org.id, body.nextStep, '/body/nextStep');
  if (body.photoFileId) await assertFile(ctx, body.photoFileId, '/body/photoFileId');
  if (!body.photoFileId) warnings.push('no_photo');
  const id = newId();
  const userId = actorId(ctx);
  const row = await ctx.db.transaction(async (tx) => {
    const now = new Date();
    const values: PatientRow = {
      id,
      organizationId: org.id,
      mrn: await nextMrn(tx, org.mrnPrefix, now.getUTCFullYear()),
      givenNames: body.givenNames.trim(),
      fatherFamily: body.fatherFamily.trim(),
      motherFamily: body.motherFamily?.trim() || null,
      family: fullFamily(body.fatherFamily.trim(), body.motherFamily?.trim()),
      nameUse: body.nameUse ?? null,
      birthDate: body.birthDate,
      sex: body.sex,
      phone: body.phone ?? null,
      email: body.email ?? null,
      preferredLocale: body.preferredLocale ?? null,
      interpreterNeeded: body.interpreterNeeded ?? false,
      photoFileId: body.photoFileId ?? null,
      deceasedAt: null,
      notes: body.notes ?? null,
      notesLocale: body.notes ? ctx.locale : null,
      country: body.country,
      regionCode: body.regionCode ?? null,
      municipalityCode: body.municipalityCode ?? null,
      cityName: body.cityName?.trim() || null,
      locality: body.locality?.trim() || null,
      addressLine: body.addressLine ?? null,
      neighborhoodReference: body.neighborhoodReference ?? null,
      postalCode: body.postalCode ?? null,
      needsLodging: body.needsLodging ?? false,
      needsTransport: body.needsTransport ?? false,
      needsFinancial: body.needsFinancial ?? false,
      supportNotes: body.supportNotes ?? null,
      candidacyStatus: 'candidate',
      holdReasonCode: null,
      holdNotes: null,
      createdBy: userId,
      updatedBy: userId,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await tx.insert(patients).values(values);
    if (body.contacts.length > 0) {
      await tx
        .insert(patientContacts)
        .values(body.contacts.map((c, i) => contactValues(values, c, i)));
    }
    for (const identifier of body.identifiers ?? []) {
      await tx
        .insert(patientIdentifiers)
        .values({ id: newId(), organizationId: org.id, patientId: id, ...identifier });
    }
    if (body.cleftDiagnosis) {
      await tx
        .insert(patientConditions)
        .values(
          conditionValues(values, { ...body.cleftDiagnosis, isCleftDiagnosis: true }, ctx.locale),
        );
    }
    await tx.insert(candidacyEvents).values({
      id: newId(),
      organizationId: org.id,
      patientId: id,
      status: 'candidate',
      holdReasonCode: null,
      notes: null,
      roundId: null,
      changedBy: userId,
      changedAt: now,
    });
    await addNextStep(ctx, tx, values, firstStep, body.nextStep ? 'manual' : 'protocol');
    await ctx.audit({
      action: 'patients.create',
      entityType: 'patient',
      entityId: id,
      after: {
        ...values,
        contacts: body.contacts,
        identifiers: body.identifiers ?? [],
        cleftDiagnosis: body.cleftDiagnosis ?? null,
      },
    });
    return values;
  });
  return { patient: await patientDto(ctx, urls, row, ctx.db.write), warnings };
}

function conditionValues(
  patient: Pick<PatientRow, 'id' | 'organizationId'>,
  body: PatientConditionBody,
  locale: string,
) {
  const now = new Date();
  return {
    id: newId(),
    organizationId: patient.organizationId,
    patientId: patient.id,
    icd10Code: body.icd10Code,
    side: body.side ?? null,
    status: body.status ?? 'active',
    isCleftDiagnosis: body.isCleftDiagnosis ?? false,
    onsetDate: body.onsetDate ?? null,
    notes: body.notes ?? null,
    notesLocale: body.notes ? locale : null,
    createdAt: now,
    updatedAt: now,
  };
}

export async function update(
  request: FastifyRequest,
  urls: UrlDeps,
  id: string,
  body: UpdatePatientBody,
): Promise<PatientSaved> {
  const ctx = request.ctx;
  const before = await patientInScope(ctx, id, ctx.db.write);
  if (body.photoFileId) await assertFile(ctx, body.photoFileId, '/body/photoFileId');
  const birthDate = body.birthDate ?? before.birthDate;
  if (birthDate > today()) throw fieldError('/body/birthDate', 'future_date');
  const contacts = await contactsOf(ctx.db.read, id);
  if (isMinor(birthDate, today()) && !contacts.some((c) => c.isLegalGuardian)) {
    throw new AppError({ status: 422, code: 'guardian_required' });
  }
  const father = body.fatherFamily?.trim() ?? before.fatherFamily;
  const mother =
    body.motherFamily !== undefined ? body.motherFamily?.trim() || null : before.motherFamily;
  const changes: Partial<PatientRow> = {
    ...Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined)),
    fatherFamily: father,
    motherFamily: mother,
    family: fullFamily(father, mother),
    updatedBy: actorId(ctx),
    updatedAt: new Date(),
  };
  if (body.notes !== undefined) changes.notesLocale = body.notes ? ctx.locale : null;
  const row = await ctx.db.transaction(async (tx) => {
    await tx.update(patients).set(changes).where(eq(patients.id, id));
    const after = { ...before, ...changes } as PatientRow;
    await ctx.audit({
      action: 'patients.update',
      entityType: 'patient',
      entityId: id,
      before,
      after,
    });
    return after;
  });
  const warnings: string[] = [];
  if (!row.phone && !row.email && !contacts.some((c) => c.phone)) warnings.push('no_phone');
  return { patient: await patientDto(ctx, urls, row, ctx.db.write), warnings };
}

export async function remove(request: FastifyRequest, id: string): Promise<void> {
  const ctx = request.ctx;
  const before = await patientInScope(ctx, id);
  await ctx.db.transaction(async (tx) => {
    await tx
      .update(patients)
      .set({ deletedAt: new Date(), updatedBy: actorId(ctx) })
      .where(eq(patients.id, id));
    await ctx.audit({ action: 'patients.delete', entityType: 'patient', entityId: id, before });
  });
}

export async function putContacts(request: FastifyRequest, id: string, body: ContactsBody) {
  const ctx = request.ctx;
  const patient = await patientInScope(ctx, id);
  const warnings = await checkContacts(
    ctx,
    patient.organizationId,
    patient.birthDate,
    patient.phone,
    patient.email,
    body.contacts,
  );
  const before = (await contactsOf(ctx.db.read, id)).map(contactDto);
  await ctx.db.transaction(async (tx) => {
    // Opt-outs survive a rewrite of the contact list (same phone keeps its opt-out).
    const optedOut = new Map(
      before
        .filter((c) => c.phone && c.whatsappOptedOutAt)
        .map((c) => [c.phone, c.whatsappOptedOutAt]),
    );
    await tx.delete(patientContacts).where(eq(patientContacts.patientId, id));
    if (body.contacts.length > 0) {
      await tx.insert(patientContacts).values(
        body.contacts.map((contact, index) => {
          const values = contactValues(patient, contact, index);
          const opted = contact.phone ? optedOut.get(contact.phone) : undefined;
          return opted ? { ...values, whatsappOptedOutAt: new Date(opted) } : values;
        }),
      );
    }
    await ctx.audit({
      action: 'patients.contacts',
      entityType: 'patient',
      entityId: id,
      before,
      after: body.contacts,
    });
  });
  return { contacts: (await contactsOf(ctx.db.write, id)).map(contactDto), warnings };
}

// --- conditions, allergies, identifiers -----------------------------------------------------

export async function addCondition(
  request: FastifyRequest,
  id: string,
  body: PatientConditionBody,
) {
  const ctx = request.ctx;
  const patient = await patientInScope(ctx, id);
  await assertIcd10(ctx, body.icd10Code, '/body/icd10Code');
  const values = conditionValues(patient, body, ctx.locale);
  await ctx.db.transaction(async (tx) => {
    await tx.insert(patientConditions).values(values);
    await ctx.audit({
      action: 'conditions.create',
      entityType: 'condition',
      entityId: values.id,
      after: values,
    });
  });
  return conditionDto(values, await icd10Descriptions(ctx.db.read, [values.icd10Code], ctx.locale));
}

export async function updateCondition(
  request: FastifyRequest,
  id: string,
  conditionId: string,
  body: PatientConditionBody,
) {
  const ctx = request.ctx;
  await patientInScope(ctx, id);
  const [before] = await ctx.db.read
    .select()
    .from(patientConditions)
    .where(and(eq(patientConditions.id, conditionId), eq(patientConditions.patientId, id)));
  if (!before) throw new AppError({ status: 404, code: 'not_found' });
  if (body.icd10Code !== before.icd10Code)
    await assertIcd10(ctx, body.icd10Code, '/body/icd10Code');
  const after: ConditionRow = {
    ...before,
    icd10Code: body.icd10Code,
    side: body.side !== undefined ? body.side : before.side,
    status: body.status ?? before.status,
    isCleftDiagnosis: body.isCleftDiagnosis ?? before.isCleftDiagnosis,
    onsetDate: body.onsetDate !== undefined ? body.onsetDate : before.onsetDate,
    notes: body.notes !== undefined ? body.notes : before.notes,
    notesLocale: body.notes !== undefined ? (body.notes ? ctx.locale : null) : before.notesLocale,
    updatedAt: new Date(),
  };
  await ctx.db.transaction(async (tx) => {
    await tx.update(patientConditions).set(after).where(eq(patientConditions.id, conditionId));
    await ctx.audit({
      action: 'conditions.update',
      entityType: 'condition',
      entityId: conditionId,
      before,
      after,
    });
  });
  return conditionDto(after, await icd10Descriptions(ctx.db.read, [after.icd10Code], ctx.locale));
}

export async function deleteChild(
  request: FastifyRequest,
  id: string,
  kind: 'condition' | 'allergy' | 'identifier',
  childId: string,
): Promise<void> {
  const ctx = request.ctx;
  await patientInScope(ctx, id);
  const table = {
    condition: patientConditions,
    allergy: patientAllergies,
    identifier: patientIdentifiers,
  }[kind];
  const [before] = await ctx.db.read
    .select()
    .from(table)
    .where(and(eq(table.id, childId), eq(table.patientId, id)));
  if (!before) throw new AppError({ status: 404, code: 'not_found' });
  await ctx.db.transaction(async (tx) => {
    await tx.delete(table).where(eq(table.id, childId));
    await ctx.audit({
      action: `${kind === 'allergy' ? 'allergies' : `${kind}s`}.delete`,
      entityType: kind,
      entityId: childId,
      before,
    });
  });
}

export async function addAllergy(request: FastifyRequest, id: string, body: PatientAllergyBody) {
  const ctx = request.ctx;
  const patient = await patientInScope(ctx, id);
  const now = new Date();
  const values = {
    id: newId(),
    organizationId: patient.organizationId,
    patientId: id,
    substance: body.substance,
    reaction: body.reaction ?? null,
    severity: body.severity ?? null,
    status: body.status ?? 'active',
    createdAt: now,
    updatedAt: now,
  };
  await ctx.db.transaction(async (tx) => {
    await tx.insert(patientAllergies).values(values);
    await ctx.audit({
      action: 'allergies.create',
      entityType: 'allergy',
      entityId: values.id,
      after: values,
    });
  });
  return {
    id: values.id,
    substance: values.substance,
    reaction: values.reaction,
    severity: values.severity,
    status: values.status,
  };
}

export async function addIdentifier(
  request: FastifyRequest,
  id: string,
  body: PatientIdentifierBody,
) {
  const ctx = request.ctx;
  const patient = await patientInScope(ctx, id);
  const values = { id: newId(), organizationId: patient.organizationId, patientId: id, ...body };
  await ctx.db.transaction(async (tx) => {
    await tx.insert(patientIdentifiers).values(values);
    await ctx.audit({
      action: 'identifiers.create',
      entityType: 'identifier',
      entityId: values.id,
      after: values,
    });
  });
  return { id: values.id, type: values.type, country: values.country, value: values.value };
}

// --- candidacy ------------------------------------------------------------------------------

/**
 * Applies a candidacy change inside `tx` (screening and planning call it too): checks the
 * transition, requires a coded hold reason plus a next step for `on_hold`, records the history
 * event and audits.
 */
export async function applyCandidacy(
  ctx: RequestContext,
  tx: Db,
  patient: PatientRow,
  change: CandidacyBody,
): Promise<PatientRow> {
  const to: CandidacyStatus = change.status;
  if (patient.candidacyStatus === to && to !== 'on_hold') return patient;
  if (patient.candidacyStatus !== to && !canTransition(patient.candidacyStatus, to)) {
    throw new AppError({
      status: 409,
      code: 'invalid_transition',
      detail: `${patient.candidacyStatus} → ${to}`,
    });
  }
  if (to === 'on_hold') {
    if (!change.holdReasonCode) throw fieldError('/body/holdReasonCode', 'required');
    await assertCode(
      ctx,
      'hold_reason',
      change.holdReasonCode,
      patient.organizationId,
      '/body/holdReasonCode',
    );
    if (!change.nextStep) throw new AppError({ status: 422, code: 'next_step_required' });
  }
  if (change.nextStep)
    await checkNextStep(ctx, patient.organizationId, change.nextStep, '/body/nextStep');
  const now = new Date();
  const after: PatientRow = {
    ...patient,
    candidacyStatus: to,
    holdReasonCode: to === 'on_hold' ? (change.holdReasonCode ?? null) : null,
    holdNotes: to === 'on_hold' ? (change.notes ?? null) : null,
    updatedBy: actorId(ctx),
    updatedAt: now,
  };
  await tx
    .update(patients)
    .set({
      candidacyStatus: after.candidacyStatus,
      holdReasonCode: after.holdReasonCode,
      holdNotes: after.holdNotes,
      updatedBy: after.updatedBy,
      updatedAt: now,
    })
    .where(eq(patients.id, patient.id));
  await tx.insert(candidacyEvents).values({
    id: newId(),
    organizationId: patient.organizationId,
    patientId: patient.id,
    status: to,
    holdReasonCode: after.holdReasonCode,
    notes: change.notes ?? null,
    roundId: change.roundId ?? null,
    changedBy: actorId(ctx),
    changedAt: now,
  });
  if (change.nextStep) {
    await addNextStep(ctx, tx, patient, change.nextStep, to === 'on_hold' ? 'hold' : 'manual');
  }
  await ctx.audit({
    action: 'patients.candidacy',
    entityType: 'patient',
    entityId: patient.id,
    before: { status: patient.candidacyStatus, holdReasonCode: patient.holdReasonCode },
    after: {
      status: to,
      holdReasonCode: after.holdReasonCode,
      notes: change.notes ?? null,
      roundId: change.roundId ?? null,
    },
  });
  return after;
}

export async function changeCandidacy(
  request: FastifyRequest,
  urls: UrlDeps,
  id: string,
  body: CandidacyBody,
): Promise<Patient> {
  const ctx = request.ctx;
  if (!ctx.can('patients.write') && !ctx.can('screening.run')) ctx.require('patients.write');
  const patient = await patientInScope(ctx, id, ctx.db.write);
  const after = await ctx.db.transaction((tx) => applyCandidacy(ctx, tx, patient, body));
  return patientDto(ctx, urls, after, ctx.db.write);
}

export async function history(request: FastifyRequest, id: string) {
  const ctx = request.ctx;
  await patientInScope(ctx, id);
  return (await candidacyHistory(ctx.db.read, id)).map(({ event, name }) => ({
    id: event.id,
    status: event.status,
    holdReasonCode: event.holdReasonCode,
    notes: event.notes,
    changedBy: event.changedBy,
    changedByName: name,
    changedAt: iso(event.changedAt),
  }));
}

// --- next steps -----------------------------------------------------------------------------

export async function listSteps(request: FastifyRequest, id: string): Promise<NextStep[]> {
  const ctx = request.ctx;
  await patientInScope(ctx, id);
  const on = today();
  return (await nextStepsOf(ctx.db.read, id)).map((s) => toNextStep(s.step, s.assignee, on));
}

function requireStepWriter(ctx: RequestContext): void {
  if (!ctx.can('patients.write') && !ctx.can('clinical.write')) ctx.require('patients.write');
}

export async function createStep(
  request: FastifyRequest,
  id: string,
  body: NextStepBody,
): Promise<NextStep> {
  const ctx = request.ctx;
  requireStepWriter(ctx);
  const patient = await patientInScope(ctx, id);
  await checkNextStep(ctx, patient.organizationId, body, '/body');
  return ctx.db.transaction((tx) => addNextStep(ctx, tx, patient, body, 'manual'));
}

export async function updateStep(
  request: FastifyRequest,
  stepId: string,
  body: UpdateNextStepBody,
): Promise<NextStep> {
  const ctx = request.ctx;
  requireStepWriter(ctx);
  const before = await findNextStep(ctx.db.write, stepId);
  if (!before) throw new AppError({ status: 404, code: 'not_found' });
  const patient = await patientInScope(ctx, before.patientId, ctx.db.write);
  const closing = body.status !== undefined && body.status !== 'open' && before.status === 'open';
  if (body.replacement)
    await checkNextStep(ctx, patient.organizationId, body.replacement, '/body/replacement');
  return ctx.db.transaction(async (tx) => {
    if (closing && !body.replacement && patient.deceasedAt === null) {
      // Never lose track: the last open step can only close with a replacement (product SPEC §7).
      if ((await countOpenSteps(tx, patient.id)) <= 1) {
        throw new AppError({ status: 409, code: 'next_step_required' });
      }
    }
    const now = new Date();
    const changes = {
      ...(body.what !== undefined ? { what: body.what } : {}),
      ...(body.dueDate !== undefined ? { dueDate: body.dueDate } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(closing ? { doneAt: now, doneBy: actorId(ctx), doneNote: body.doneNote ?? null } : {}),
      updatedAt: now,
    };
    await tx.update(nextSteps).set(changes).where(eq(nextSteps.id, stepId));
    const after = { ...before, ...changes };
    await ctx.audit({
      action: 'next_steps.update',
      entityType: 'next_step',
      entityId: stepId,
      before,
      after,
    });
    if (body.replacement) await addNextStep(ctx, tx, patient, body.replacement, 'manual');
    return toNextStep(after, null, today());
  });
}

// --- external providers & saved lists -------------------------------------------------------

function providerDto(row: typeof externalProviders.$inferSelect): ExternalProvider {
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    kind: row.kind,
    place: row.place,
    phone: row.phone,
  };
}

export async function providers(
  request: FastifyRequest,
  organizationId?: string,
): Promise<ExternalProvider[]> {
  const scope = narrowScope(await orgScope(request.ctx), organizationId);
  return (
    await providersOf(request.ctx.db.read, scopeFilter(externalProviders.organizationId, scope))
  ).map(providerDto);
}

export async function createProvider(
  request: FastifyRequest,
  body: ExternalProviderBody,
): Promise<ExternalProvider> {
  const ctx = request.ctx;
  requireStepWriter(ctx);
  await assertOrgInScope(ctx, body.organizationId);
  const now = new Date();
  const row = {
    id: newId(),
    organizationId: body.organizationId,
    name: body.name,
    kind: body.kind,
    place: body.place ?? null,
    phone: body.phone ?? null,
    createdAt: now,
    updatedAt: now,
  };
  await ctx.db.transaction(async (tx) => {
    await tx.insert(externalProviders).values(row);
    await ctx.audit({
      action: 'external_providers.create',
      entityType: 'external_provider',
      entityId: row.id,
      after: row,
    });
  });
  return providerDto(row);
}

function savedListDto(row: typeof savedLists.$inferSelect): SavedList {
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    shared: row.ownerUserId === null,
    filter: row.filter,
  };
}

export async function listSaved(request: FastifyRequest): Promise<SavedList[]> {
  const ctx = request.ctx;
  const scope = await orgScope(ctx);
  return (
    await savedListsOf(ctx.db.read, scopeFilter(savedLists.organizationId, scope), actorId(ctx))
  ).map(savedListDto);
}

export async function createSaved(
  request: FastifyRequest,
  body: SavedListBody,
): Promise<SavedList> {
  const ctx = request.ctx;
  await assertOrgInScope(ctx, body.organizationId);
  const shared = body.shared ?? false;
  if (shared) ctx.require('patients.write');
  const owner = actorId(ctx);
  if (!shared && !owner) throw new AppError({ status: 403, code: 'forbidden' });
  const now = new Date();
  const row = {
    id: newId(),
    organizationId: body.organizationId,
    ownerUserId: shared ? null : owner,
    name: body.name,
    filter: body.filter,
    sort: 0,
    createdAt: now,
    updatedAt: now,
  };
  await ctx.db.transaction(async (tx) => {
    await tx.insert(savedLists).values(row);
    await ctx.audit({
      action: 'saved_lists.create',
      entityType: 'saved_list',
      entityId: row.id,
      after: row,
    });
  });
  return savedListDto(row);
}

export async function deleteSaved(request: FastifyRequest, id: string): Promise<void> {
  const ctx = request.ctx;
  const row = await findSavedList(ctx.db.read, id);
  if (!row || !inScope(await orgScope(ctx), row.organizationId))
    throw new AppError({ status: 404, code: 'not_found' });
  if (row.ownerUserId === null) ctx.require('patients.write');
  else if (row.ownerUserId !== actorId(ctx)) throw new AppError({ status: 404, code: 'not_found' });
  await ctx.db.transaction(async (tx) => {
    await tx.delete(savedLists).where(eq(savedLists.id, id));
    await ctx.audit({
      action: 'saved_lists.delete',
      entityType: 'saved_list',
      entityId: id,
      before: row,
    });
  });
}
