/**
 * Clinical records (plan/15). Reads need the patient in scope; writes also need the specialty of
 * the record among the author's specialties (`assertSpecialtyWrite`). Photos, videos and
 * consents are never required: these routes only record what was taken.
 */
import { eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';

import type { MjolnirConfig } from '@mjolnir/config';
import { newId } from '@mjolnir/db';
import {
  clinicalNotes,
  consents,
  observations,
  patientContacts,
  patientMedia,
  prescriptions,
  studies,
} from '@mjolnir/db/schema/tenant';
import {
  OTHER_SPECIALTY,
  type ClinicalNote,
  type ClinicalNoteBody,
  type Consent,
  type ConsentBody,
  type ObservationBody,
  type ObservationDto,
  type PatientMedia,
  type PatientMediaBody,
  type Prescription,
  type PrescriptionBody,
  type Study,
  type StudyBody,
  type TimelineEntry,
  type UpdateClinicalNoteBody,
  type UpdatePrescriptionBody,
} from '@mjolnir/schemas';

import {
  consentsOf,
  findMedia,
  findNote,
  findPrescription,
  findStudy,
  mediaOf,
  notesOf,
  observationsOf,
  prescriptionsOf,
  studiesOf,
  timelineSources,
  type NoteRow,
} from './repository.js';
import type { RequestContext } from '../../lib/context.js';
import { AppError } from '../../lib/problem.js';
import { iso } from '../../lib/schemas.js';
import { findLiveFilesByIds } from '../files/repository.js';
import type { UrlDeps } from '../files/service.js';
import { catalogHas } from '../organizations/repository.js';
import {
  actorId,
  assertFile,
  assertSpecialtyWrite,
  patientInScope,
  signFiles,
  today,
} from '../patients/access.js';
import { fieldError } from '../patients/service.js';
import { afterTranslatableWrite, detectSourceLocale } from '../translations/hooks.js';
import { translatableTexts } from '../translations/service.js';

export interface ClinicalDeps {
  config: MjolnirConfig;
  urls: UrlDeps;
}

async function assertSpecialtyCode(
  ctx: RequestContext,
  code: string,
  organizationId: string,
): Promise<void> {
  if (!(await catalogHas(ctx.db.read, 'specialty', code, organizationId))) {
    throw new AppError({
      status: 422,
      code: 'validation_failed',
      errors: [{ path: '/body/specialtyCode', code: 'unknown_code', message: code }],
    });
  }
}

function noteDto(row: NoteRow, author: string | null, body: ClinicalNote['body']): ClinicalNote {
  return {
    id: row.id,
    patientId: row.patientId,
    specialtyCode: row.specialtyCode,
    authorId: row.authorId,
    authorName: author,
    noteType: row.noteType,
    title: row.title,
    body,
    bodyLocale: row.bodyLocale,
    encounterDate: row.encounterDate,
    roundId: row.roundId,
    specialistName: row.specialistName,
    specialtyLabel: row.specialtyLabel,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

// --- notes ----------------------------------------------------------------------------------

export async function listNotes(
  request: FastifyRequest,
  deps: ClinicalDeps,
  patientId: string,
  query: { specialty?: string; translate?: string },
): Promise<ClinicalNote[]> {
  const ctx = request.ctx;
  await patientInScope(ctx, patientId);
  const rows = await notesOf(ctx.db.read, patientId, query.specialty);
  const texts = query.translate
    ? await translatableTexts(
        ctx,
        deps.config,
        'clinical_note',
        'body',
        rows.map(({ note }) => ({ id: note.id, text: note.body, locale: note.bodyLocale })),
        query.translate,
      )
    : undefined;
  return rows.map(({ note, author }) =>
    noteDto(note, author, texts?.get(note.id) ?? note.body ?? ''),
  );
}

export async function createNote(
  request: FastifyRequest,
  deps: ClinicalDeps,
  patientId: string,
  body: ClinicalNoteBody,
): Promise<ClinicalNote> {
  const ctx = request.ctx;
  const patient = await patientInScope(ctx, patientId);
  const other = body.specialtyCode === OTHER_SPECIALTY;
  if (other) {
    // "Other specialties": a specialty without its own tab, named by the author.
    if (!body.specialistName?.trim()) throw fieldError('/body/specialistName', 'required');
    if (!body.specialtyLabel?.trim()) throw fieldError('/body/specialtyLabel', 'required');
  } else {
    await assertSpecialtyCode(ctx, body.specialtyCode, patient.organizationId);
  }
  await assertSpecialtyWrite(ctx, body.specialtyCode, patientId);
  const { locale } = await detectSourceLocale(ctx, deps.config, body.body);
  const now = new Date();
  const row: NoteRow = {
    id: newId(),
    organizationId: patient.organizationId,
    patientId,
    specialtyCode: body.specialtyCode,
    authorId: actorId(ctx),
    noteType: body.noteType ?? 'evaluation',
    title: body.title ?? null,
    body: body.body,
    bodyLocale: locale,
    encounterDate: body.encounterDate ?? today(),
    roundId: body.roundId ?? null,
    specialistName: other ? (body.specialistName?.trim() ?? null) : null,
    specialtyLabel: other ? (body.specialtyLabel?.trim() ?? null) : null,
    createdAt: now,
    updatedAt: now,
  };
  await ctx.db.transaction(async (tx) => {
    await tx.insert(clinicalNotes).values(row);
    await ctx.audit({
      action: 'clinical_notes.create',
      entityType: 'clinical_note',
      entityId: row.id,
      after: row,
    });
  });
  await afterTranslatableWrite(ctx, deps.config, {
    entityType: 'clinical_note',
    entityId: row.id,
    field: 'body',
    sourceLocale: locale,
  });
  return noteDto(row, null, row.body ?? '');
}

export async function updateNote(
  request: FastifyRequest,
  deps: ClinicalDeps,
  id: string,
  body: UpdateClinicalNoteBody,
): Promise<ClinicalNote> {
  const ctx = request.ctx;
  const found = await findNote(ctx.db.write, id);
  if (!found) throw new AppError({ status: 404, code: 'not_found' });
  await patientInScope(ctx, found.note.patientId);
  await assertSpecialtyWrite(ctx, found.note.specialtyCode, found.note.patientId);
  // Only the author edits a note; others add their own.
  if (found.note.authorId !== actorId(ctx)) throw new AppError({ status: 403, code: 'not_author' });
  const before = found.note;
  const bodyChanged = body.body !== undefined && body.body !== before.body;
  const locale = bodyChanged
    ? (await detectSourceLocale(ctx, deps.config, body.body)).locale
    : before.bodyLocale;
  const after: NoteRow = {
    ...before,
    ...(body.noteType !== undefined ? { noteType: body.noteType } : {}),
    ...(body.title !== undefined ? { title: body.title } : {}),
    ...(body.body !== undefined ? { body: body.body, bodyLocale: locale } : {}),
    ...(body.encounterDate !== undefined ? { encounterDate: body.encounterDate } : {}),
    ...(before.specialtyCode === OTHER_SPECIALTY && body.specialistName?.trim()
      ? { specialistName: body.specialistName.trim() }
      : {}),
    ...(before.specialtyCode === OTHER_SPECIALTY && body.specialtyLabel?.trim()
      ? { specialtyLabel: body.specialtyLabel.trim() }
      : {}),
    updatedAt: new Date(),
  };
  await ctx.db.transaction(async (tx) => {
    await tx.update(clinicalNotes).set(after).where(eq(clinicalNotes.id, id));
    await ctx.audit({
      action: 'clinical_notes.update',
      entityType: 'clinical_note',
      entityId: id,
      before,
      after,
    });
  });
  if (bodyChanged) {
    await afterTranslatableWrite(ctx, deps.config, {
      entityType: 'clinical_note',
      entityId: id,
      field: 'body',
      sourceLocale: locale,
    });
  }
  return noteDto(after, found.author, after.body ?? '');
}

// --- observations ---------------------------------------------------------------------------

function observationDto(row: typeof observations.$inferSelect): ObservationDto {
  return {
    id: row.id,
    code: row.code,
    value: row.value,
    unit: row.unit,
    specialtyCode: row.specialtyCode,
    effectiveAt: iso(row.effectiveAt),
    roundId: row.roundId,
  };
}

export async function listObservations(
  request: FastifyRequest,
  patientId: string,
): Promise<ObservationDto[]> {
  await patientInScope(request.ctx, patientId);
  return (await observationsOf(request.ctx.db.read, patientId)).map(observationDto);
}

export async function createObservation(
  request: FastifyRequest,
  patientId: string,
  body: ObservationBody,
): Promise<ObservationDto> {
  const ctx = request.ctx;
  const patient = await patientInScope(ctx, patientId);
  await assertSpecialtyCode(ctx, body.specialtyCode, patient.organizationId);
  await assertSpecialtyWrite(ctx, body.specialtyCode, patientId);
  const now = new Date();
  const row = {
    id: newId(),
    organizationId: patient.organizationId,
    patientId,
    code: body.code,
    value: body.value,
    unit: body.unit ?? null,
    specialtyCode: body.specialtyCode,
    effectiveAt: body.effectiveAt ? new Date(body.effectiveAt) : now,
    roundId: body.roundId ?? null,
    recordedBy: actorId(ctx),
    createdAt: now,
  };
  await ctx.db.transaction(async (tx) => {
    await tx.insert(observations).values(row);
    await ctx.audit({
      action: 'observations.create',
      entityType: 'observation',
      entityId: row.id,
      after: row,
    });
  });
  return observationDto(row);
}

// --- prescriptions --------------------------------------------------------------------------

function prescriptionDto(
  row: typeof prescriptions.$inferSelect,
  prescriber: string | null,
): Prescription {
  return {
    id: row.id,
    specialtyCode: row.specialtyCode,
    prescriberId: row.prescriberId,
    prescriberName: prescriber,
    medication: row.medication,
    dose: row.dose,
    duration: row.duration,
    status: row.status,
    prescribedOn: row.prescribedOn,
    notes: row.notes,
  };
}

export async function listPrescriptions(
  request: FastifyRequest,
  patientId: string,
): Promise<Prescription[]> {
  await patientInScope(request.ctx, patientId);
  return (await prescriptionsOf(request.ctx.db.read, patientId)).map(({ rx, prescriber }) =>
    prescriptionDto(rx, prescriber),
  );
}

export async function createPrescription(
  request: FastifyRequest,
  patientId: string,
  body: PrescriptionBody,
): Promise<Prescription> {
  const ctx = request.ctx;
  const patient = await patientInScope(ctx, patientId);
  await assertSpecialtyCode(ctx, body.specialtyCode, patient.organizationId);
  await assertSpecialtyWrite(ctx, body.specialtyCode);
  const now = new Date();
  const row = {
    id: newId(),
    organizationId: patient.organizationId,
    patientId,
    specialtyCode: body.specialtyCode,
    prescriberId: actorId(ctx),
    medication: body.medication,
    dose: body.dose,
    duration: body.duration ?? null,
    status: 'active' as const,
    prescribedOn: body.prescribedOn ?? today(),
    notes: body.notes ?? null,
    createdAt: now,
    updatedAt: now,
  };
  await ctx.db.transaction(async (tx) => {
    await tx.insert(prescriptions).values(row);
    await ctx.audit({
      action: 'prescriptions.create',
      entityType: 'prescription',
      entityId: row.id,
      after: row,
    });
  });
  return prescriptionDto(row, null);
}

export async function updatePrescription(
  request: FastifyRequest,
  id: string,
  body: UpdatePrescriptionBody,
): Promise<Prescription> {
  const ctx = request.ctx;
  const before = await findPrescription(ctx.db.write, id);
  if (!before) throw new AppError({ status: 404, code: 'not_found' });
  await patientInScope(ctx, before.patientId);
  await assertSpecialtyWrite(ctx, before.specialtyCode);
  const after = {
    ...before,
    ...(body.status !== undefined ? { status: body.status } : {}),
    ...(body.notes !== undefined ? { notes: body.notes } : {}),
    updatedAt: new Date(),
  };
  await ctx.db.transaction(async (tx) => {
    await tx.update(prescriptions).set(after).where(eq(prescriptions.id, id));
    await ctx.audit({
      action: 'prescriptions.update',
      entityType: 'prescription',
      entityId: id,
      before,
      after,
    });
  });
  return prescriptionDto(after, null);
}

// --- studies --------------------------------------------------------------------------------

async function studyDtos(
  ctx: RequestContext,
  deps: ClinicalDeps,
  rows: (typeof studies.$inferSelect)[],
): Promise<Study[]> {
  const files = await signFiles(
    ctx,
    deps.urls,
    rows.map((row) => row.fileId),
  );
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    fileId: row.fileId,
    fileUrl: row.fileId ? (files.get(row.fileId)?.url ?? null) : null,
    url: row.url,
    physicalLocation: row.physicalLocation,
    studyType: row.studyType,
    specialtyCode: row.specialtyCode,
    studyDate: row.studyDate,
    notes: row.notes,
    createdAt: iso(row.createdAt),
  }));
}

export async function listStudies(
  request: FastifyRequest,
  deps: ClinicalDeps,
  patientId: string,
): Promise<Study[]> {
  await patientInScope(request.ctx, patientId);
  return studyDtos(request.ctx, deps, await studiesOf(request.ctx.db.read, patientId));
}

export async function createStudy(
  request: FastifyRequest,
  deps: ClinicalDeps,
  patientId: string,
  body: StudyBody,
): Promise<Study> {
  const ctx = request.ctx;
  const patient = await patientInScope(ctx, patientId);
  await assertSpecialtyCode(ctx, body.specialtyCode, patient.organizationId);
  await assertSpecialtyWrite(ctx, body.specialtyCode);
  const missing = (path: string) =>
    new AppError({
      status: 422,
      code: 'validation_failed',
      errors: [{ path, code: 'required', message: path }],
    });
  if (body.kind === 'file') {
    if (!body.fileId) throw missing('/body/fileId');
    await assertFile(ctx, body.fileId, '/body/fileId');
  }
  if (body.kind === 'link' && !body.url) throw missing('/body/url');
  if (body.kind === 'physical' && !body.physicalLocation) throw missing('/body/physicalLocation');
  const now = new Date();
  const row = {
    id: newId(),
    organizationId: patient.organizationId,
    patientId,
    kind: body.kind,
    fileId: body.kind === 'file' ? (body.fileId ?? null) : null,
    url: body.kind === 'link' ? (body.url ?? null) : null,
    physicalLocation: body.kind === 'physical' ? (body.physicalLocation ?? null) : null,
    studyType: body.studyType,
    specialtyCode: body.specialtyCode,
    studyDate: body.studyDate,
    notes: body.notes ?? null,
    createdBy: actorId(ctx),
    createdAt: now,
    updatedAt: now,
  };
  await ctx.db.transaction(async (tx) => {
    await tx.insert(studies).values(row);
    await ctx.audit({
      action: 'studies.create',
      entityType: 'study',
      entityId: row.id,
      after: row,
    });
  });
  return (await studyDtos(ctx, deps, [row]))[0] as Study;
}

export async function deleteStudy(request: FastifyRequest, id: string): Promise<void> {
  const ctx = request.ctx;
  const before = await findStudy(ctx.db.read, id);
  if (!before) throw new AppError({ status: 404, code: 'not_found' });
  await patientInScope(ctx, before.patientId);
  await assertSpecialtyWrite(ctx, before.specialtyCode);
  await ctx.db.transaction(async (tx) => {
    await tx.delete(studies).where(eq(studies.id, id));
    await ctx.audit({ action: 'studies.delete', entityType: 'study', entityId: id, before });
  });
}

// --- media & consents -----------------------------------------------------------------------

function requireMediaWriter(ctx: RequestContext): void {
  if (!ctx.can('patients.write') && !ctx.can('clinical.write') && !ctx.can('screening.run')) {
    ctx.require('patients.write');
  }
}

export async function listMedia(
  request: FastifyRequest,
  deps: ClinicalDeps,
  patientId: string,
): Promise<PatientMedia[]> {
  const ctx = request.ctx;
  await patientInScope(ctx, patientId);
  const rows = await mediaOf(ctx.db.read, patientId);
  const files = await signFiles(
    ctx,
    deps.urls,
    rows.map((row) => row.fileId),
  );
  return rows.map((row) => ({
    id: row.id,
    fileId: row.fileId,
    url: files.get(row.fileId)?.url ?? null,
    mime: files.get(row.fileId)?.mime ?? 'application/octet-stream',
    kind: row.kind,
    viewCode: row.viewCode,
    session: row.session,
    roundId: row.roundId,
    takenAt: iso(row.takenAt),
  }));
}

export async function addMedia(
  request: FastifyRequest,
  deps: ClinicalDeps,
  patientId: string,
  body: PatientMediaBody,
): Promise<PatientMedia> {
  const ctx = request.ctx;
  requireMediaWriter(ctx);
  const patient = await patientInScope(ctx, patientId);
  const [file] = await findLiveFilesByIds(ctx.db.read, [body.fileId]);
  if (!file) {
    throw new AppError({
      status: 422,
      code: 'validation_failed',
      errors: [{ path: '/body/fileId', code: 'unknown_file', message: body.fileId }],
    });
  }
  const kind = file.mime.startsWith('video/')
    ? 'video'
    : file.mime.startsWith('image/')
      ? 'photo'
      : null;
  if (!kind) throw new AppError({ status: 415, code: 'unsupported_media_type' });
  const row = {
    id: newId(),
    organizationId: patient.organizationId,
    patientId,
    fileId: body.fileId,
    kind,
    viewCode: body.viewCode ?? null,
    session: body.session,
    roundId: body.roundId ?? null,
    takenAt: body.takenAt ? new Date(body.takenAt) : new Date(),
    createdBy: actorId(ctx),
    createdAt: new Date(),
  } as const;
  await ctx.db.transaction(async (tx) => {
    await tx.insert(patientMedia).values(row);
    await ctx.audit({ action: 'media.create', entityType: 'media', entityId: row.id, after: row });
  });
  const signed = await signFiles(ctx, deps.urls, [row.fileId]);
  return {
    id: row.id,
    fileId: row.fileId,
    url: signed.get(row.fileId)?.url ?? null,
    mime: file.mime,
    kind: row.kind,
    viewCode: row.viewCode,
    session: row.session,
    roundId: row.roundId,
    takenAt: iso(row.takenAt),
  };
}

export async function deleteMedia(request: FastifyRequest, id: string): Promise<void> {
  const ctx = request.ctx;
  requireMediaWriter(ctx);
  const before = await findMedia(ctx.db.read, id);
  if (!before) throw new AppError({ status: 404, code: 'not_found' });
  await patientInScope(ctx, before.patientId);
  await ctx.db.transaction(async (tx) => {
    await tx.delete(patientMedia).where(eq(patientMedia.id, id));
    await ctx.audit({ action: 'media.delete', entityType: 'media', entityId: id, before });
  });
}

export async function listConsents(
  request: FastifyRequest,
  deps: ClinicalDeps,
  patientId: string,
): Promise<Consent[]> {
  const ctx = request.ctx;
  await patientInScope(ctx, patientId);
  const rows = await consentsOf(ctx.db.read, patientId);
  const files = await signFiles(
    ctx,
    deps.urls,
    rows.map((row) => row.fileId),
  );
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    fileId: row.fileId,
    fileUrl: row.fileId ? (files.get(row.fileId)?.url ?? null) : null,
    signedByContactId: row.signedByContactId,
    signedAt: iso(row.signedAt),
    roundId: row.roundId,
  }));
}

export async function addConsent(
  request: FastifyRequest,
  deps: ClinicalDeps,
  patientId: string,
  body: ConsentBody,
): Promise<Consent> {
  const ctx = request.ctx;
  requireMediaWriter(ctx);
  const patient = await patientInScope(ctx, patientId);
  if (body.fileId) await assertFile(ctx, body.fileId, '/body/fileId');
  if (body.signedByContactId) {
    const [contact] = await ctx.db.read
      .select({ patientId: patientContacts.patientId })
      .from(patientContacts)
      .where(eq(patientContacts.id, body.signedByContactId));
    if (contact?.patientId !== patientId) {
      throw new AppError({
        status: 422,
        code: 'validation_failed',
        errors: [
          {
            path: '/body/signedByContactId',
            code: 'unknown_contact',
            message: body.signedByContactId,
          },
        ],
      });
    }
  }
  const row = {
    id: newId(),
    organizationId: patient.organizationId,
    patientId,
    type: body.type,
    fileId: body.fileId ?? null,
    signedByContactId: body.signedByContactId ?? null,
    signedAt: body.signedAt ? new Date(body.signedAt) : new Date(),
    roundId: body.roundId ?? null,
    createdAt: new Date(),
  };
  await ctx.db.transaction(async (tx) => {
    await tx.insert(consents).values(row);
    await ctx.audit({
      action: 'consents.create',
      entityType: 'consent',
      entityId: row.id,
      after: row,
    });
  });
  return (await listConsents(request, deps, patientId)).find((c) => c.id === row.id) as Consent;
}

// --- timeline -------------------------------------------------------------------------------

export async function timeline(
  request: FastifyRequest,
  patientId: string,
  kinds?: string[],
): Promise<TimelineEntry[]> {
  const ctx = request.ctx;
  await patientInScope(ctx, patientId);
  const s = await timelineSources(ctx.db.read, patientId);
  const entries: TimelineEntry[] = [
    ...s.notes.map(({ note, author }) => ({
      id: note.id,
      kind: 'note' as const,
      at: iso(new Date(`${note.encounterDate}T12:00:00Z`)),
      specialtyCode: note.specialtyCode,
      // "Other specialties": the typed specialty and specialist stand in for the catalog ones.
      title:
        note.specialtyCode === OTHER_SPECIALTY && note.specialtyLabel
          ? [note.specialtyLabel, note.title].filter(Boolean).join(' · ')
          : (note.title ?? note.noteType),
      detail: note.body ? note.body.slice(0, 280) : null,
      actorName:
        note.specialtyCode === OTHER_SPECIALTY ? (note.specialistName ?? author) : author,
    })),
    ...s.obs.map((o) => ({
      id: o.id,
      kind: 'vitals' as const,
      at: iso(o.effectiveAt),
      specialtyCode: o.specialtyCode,
      title: o.code,
      detail: `${o.value}${o.unit ? ` ${o.unit}` : ''}`,
      actorName: null,
    })),
    ...s.rx.map(({ rx, prescriber }) => ({
      id: rx.id,
      kind: 'prescription' as const,
      at: iso(new Date(`${rx.prescribedOn}T12:00:00Z`)),
      specialtyCode: rx.specialtyCode,
      title: rx.medication,
      detail: rx.dose,
      actorName: prescriber,
    })),
    ...s.st.map((st) => ({
      id: st.id,
      kind: 'study' as const,
      at: iso(new Date(`${st.studyDate}T12:00:00Z`)),
      specialtyCode: st.specialtyCode,
      title: st.studyType,
      detail: st.notes,
      actorName: null,
    })),
    ...s.events.map(({ event, name }) => ({
      id: event.id,
      kind: 'status' as const,
      at: iso(event.changedAt),
      specialtyCode: null,
      title: event.status,
      detail: event.holdReasonCode ?? event.notes,
      actorName: name,
    })),
    ...s.steps.map(({ step, name }) => ({
      id: step.id,
      kind: 'step' as const,
      at: iso(step.doneAt ?? step.updatedAt),
      specialtyCode: step.specialtyCode,
      title: step.what,
      detail: step.doneNote,
      actorName: name,
    })),
    ...s.opNotes.map(({ note, name }) => ({
      id: note.id,
      kind: 'note' as const,
      at: iso(note.createdAt),
      specialtyCode: 'surgery',
      title: note.procedurePerformed,
      detail: note.findings,
      actorName: name,
    })),
    ...s.pacu.map(({ note, name }) => ({
      id: note.id,
      kind: 'note' as const,
      at: iso(note.createdAt),
      specialtyCode: 'anesthesia',
      title: 'PACU',
      detail: note.body,
      actorName: name,
    })),
  ];
  const wanted = kinds && kinds.length > 0 ? new Set(kinds) : null;
  return entries
    .filter((entry) => !wanted || wanted.has(entry.kind))
    .sort((a, b) => b.at.localeCompare(a.at));
}
