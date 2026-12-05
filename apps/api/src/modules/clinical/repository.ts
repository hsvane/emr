/**
 * Clinical records of a patient (plan/15): notes, observations, prescriptions, studies, media,
 * consents. Free text that readers in other languages see is registered as translatable
 * (spec §15.4) with its organization, so the translation routes honour the org scope.
 */
import { and, desc, eq, inArray } from 'drizzle-orm';

import { registerTranslatable, type Db } from '@mjolnir/db';
import {
  candidacyEvents,
  clinicalNotes,
  consents,
  nextSteps,
  observations,
  operativeNotes,
  pacuNotes,
  patientConditions,
  patientMedia,
  prescriptions,
  studies,
  surgeryCases,
  users,
} from '@mjolnir/db/schema/tenant';

export const noteBodyTranslatable = registerTranslatable({
  entityType: 'clinical_note',
  field: 'body',
  table: clinicalNotes,
  id: clinicalNotes.id,
  text: clinicalNotes.body,
  locale: clinicalNotes.bodyLocale,
  changedAt: clinicalNotes.updatedAt,
  readPermission: 'patients.read',
  organization: clinicalNotes.organizationId,
});

export const conditionNotesTranslatable = registerTranslatable({
  entityType: 'condition',
  field: 'notes',
  table: patientConditions,
  id: patientConditions.id,
  text: patientConditions.notes,
  locale: patientConditions.notesLocale,
  changedAt: patientConditions.updatedAt,
  readPermission: 'patients.read',
  organization: patientConditions.organizationId,
});

export type NoteRow = typeof clinicalNotes.$inferSelect;

export async function notesOf(db: Db, patientId: string, specialty?: string) {
  return db
    .select({ note: clinicalNotes, author: users.name })
    .from(clinicalNotes)
    .leftJoin(users, eq(users.id, clinicalNotes.authorId))
    .where(
      and(
        eq(clinicalNotes.patientId, patientId),
        specialty ? eq(clinicalNotes.specialtyCode, specialty) : undefined,
      ),
    )
    .orderBy(desc(clinicalNotes.encounterDate), desc(clinicalNotes.createdAt));
}

export async function findNote(db: Db, id: string) {
  const [row] = await db
    .select({ note: clinicalNotes, author: users.name })
    .from(clinicalNotes)
    .leftJoin(users, eq(users.id, clinicalNotes.authorId))
    .where(eq(clinicalNotes.id, id))
    .limit(1);
  return row ?? null;
}

export async function observationsOf(db: Db, patientId: string) {
  return db
    .select()
    .from(observations)
    .where(eq(observations.patientId, patientId))
    .orderBy(desc(observations.effectiveAt));
}

export async function prescriptionsOf(db: Db, patientId: string) {
  return db
    .select({ rx: prescriptions, prescriber: users.name })
    .from(prescriptions)
    .leftJoin(users, eq(users.id, prescriptions.prescriberId))
    .where(eq(prescriptions.patientId, patientId))
    .orderBy(desc(prescriptions.prescribedOn));
}

export async function findPrescription(db: Db, id: string) {
  const [row] = await db.select().from(prescriptions).where(eq(prescriptions.id, id)).limit(1);
  return row ?? null;
}

export async function studiesOf(db: Db, patientId: string) {
  return db
    .select()
    .from(studies)
    .where(eq(studies.patientId, patientId))
    .orderBy(desc(studies.studyDate));
}

export async function findStudy(db: Db, id: string) {
  const [row] = await db.select().from(studies).where(eq(studies.id, id)).limit(1);
  return row ?? null;
}

export async function mediaOf(db: Db, patientId: string) {
  return db
    .select()
    .from(patientMedia)
    .where(eq(patientMedia.patientId, patientId))
    .orderBy(desc(patientMedia.takenAt));
}

export async function findMedia(db: Db, id: string) {
  const [row] = await db.select().from(patientMedia).where(eq(patientMedia.id, id)).limit(1);
  return row ?? null;
}

export async function consentsOf(db: Db, patientId: string) {
  return db
    .select()
    .from(consents)
    .where(eq(consents.patientId, patientId))
    .orderBy(desc(consents.signedAt));
}

/** Everything the Overview timeline merges, newest first. */
export async function timelineSources(db: Db, patientId: string) {
  const [notes, obs, rx, st, events, steps, cases] = await Promise.all([
    notesOf(db, patientId),
    observationsOf(db, patientId),
    prescriptionsOf(db, patientId),
    studiesOf(db, patientId),
    db
      .select({ event: candidacyEvents, name: users.name })
      .from(candidacyEvents)
      .leftJoin(users, eq(users.id, candidacyEvents.changedBy))
      .where(eq(candidacyEvents.patientId, patientId)),
    db
      .select({ step: nextSteps, name: users.name })
      .from(nextSteps)
      .leftJoin(users, eq(users.id, nextSteps.doneBy))
      .where(and(eq(nextSteps.patientId, patientId), eq(nextSteps.status, 'done'))),
    db
      .select({ id: surgeryCases.id })
      .from(surgeryCases)
      .where(eq(surgeryCases.patientId, patientId)),
  ]);
  const caseIds = cases.map((c) => c.id);
  const [opNotes, pacu] = caseIds.length
    ? await Promise.all([
        db
          .select({ note: operativeNotes, name: users.name })
          .from(operativeNotes)
          .leftJoin(users, eq(users.id, operativeNotes.surgeonId))
          .where(inArray(operativeNotes.caseId, caseIds)),
        db
          .select({ note: pacuNotes, name: users.name })
          .from(pacuNotes)
          .leftJoin(users, eq(users.id, pacuNotes.authorId))
          .where(inArray(pacuNotes.caseId, caseIds)),
      ])
    : [[], []];
  return { notes, obs, rx, st, events, steps, opNotes, pacu };
}
