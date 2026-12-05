/**
 * Clinical records of a patient (plan/15): notes (translatable), observations, prescriptions,
 * studies, photos and videos, consents, and the unified timeline.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import {
  ClinicalListQuery,
  ClinicalNote,
  ClinicalNoteBody,
  Consent,
  ConsentBody,
  Id,
  ObservationBody,
  ObservationDto,
  PatientMedia,
  PatientMediaBody,
  Prescription,
  PrescriptionBody,
  Study,
  StudyBody,
  TIMELINE_KINDS,
  TimelineEntry,
  UpdateClinicalNoteBody,
  UpdatePrescriptionBody,
} from '@mjolnir/schemas';

import * as service from './service.js';
import { errorResponses, NoContent } from '../../lib/schemas.js';
import { fileUrlDeps } from '../files/service.js';

const IdParams = Type.Object({ id: Id });
const tags = ['clinical'];

const clinicalRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const deps = { config: app.apiConfig.config, urls: fileUrlDeps(app.apiConfig.config) };
  // Clinical writes check `clinical.write` plus the specialty in the service; media and consents
  // accept `patients.write`, `clinical.write` or `screening.run`. The route gate is `patients.read`.
  const read = { permission: 'patients.read' };

  app.get(
    '/v1/patients/:id/notes',
    {
      config: read,
      schema: {
        tags,
        summary: 'Clinical notes',
        params: IdParams,
        querystring: ClinicalListQuery,
        response: { 200: Type.Array(ClinicalNote), ...errorResponses },
      },
    },
    async (request) => service.listNotes(request, deps, request.params.id, request.query),
  );

  app.post(
    '/v1/patients/:id/notes',
    {
      config: { permission: 'clinical.write' },
      schema: {
        tags,
        summary: 'Add a clinical note',
        params: IdParams,
        body: ClinicalNoteBody,
        response: { 201: ClinicalNote, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(await service.createNote(request, deps, request.params.id, request.body)),
  );

  app.patch(
    '/v1/notes/:id',
    {
      config: { permission: 'clinical.write' },
      schema: {
        tags,
        summary: 'Edit an own note',
        params: IdParams,
        body: UpdateClinicalNoteBody,
        response: { 200: ClinicalNote, ...errorResponses },
      },
    },
    async (request) => service.updateNote(request, deps, request.params.id, request.body),
  );

  app.get(
    '/v1/patients/:id/observations',
    {
      config: read,
      schema: {
        tags,
        summary: 'Vital signs and measurements',
        params: IdParams,
        response: { 200: Type.Array(ObservationDto), ...errorResponses },
      },
    },
    async (request) => service.listObservations(request, request.params.id),
  );

  app.post(
    '/v1/patients/:id/observations',
    {
      config: { permission: 'clinical.write' },
      schema: {
        tags,
        summary: 'Record an observation',
        params: IdParams,
        body: ObservationBody,
        response: { 201: ObservationDto, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(await service.createObservation(request, request.params.id, request.body)),
  );

  app.get(
    '/v1/patients/:id/prescriptions',
    {
      config: read,
      schema: {
        tags,
        summary: 'Prescriptions',
        params: IdParams,
        response: { 200: Type.Array(Prescription), ...errorResponses },
      },
    },
    async (request) => service.listPrescriptions(request, request.params.id),
  );

  app.post(
    '/v1/patients/:id/prescriptions',
    {
      config: { permission: 'clinical.write' },
      schema: {
        tags,
        summary: 'Prescribe',
        params: IdParams,
        body: PrescriptionBody,
        response: { 201: Prescription, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(await service.createPrescription(request, request.params.id, request.body)),
  );

  app.patch(
    '/v1/prescriptions/:id',
    {
      config: { permission: 'clinical.write' },
      schema: {
        tags,
        summary: 'End or annotate a prescription',
        params: IdParams,
        body: UpdatePrescriptionBody,
        response: { 200: Prescription, ...errorResponses },
      },
    },
    async (request) => service.updatePrescription(request, request.params.id, request.body),
  );

  app.get(
    '/v1/patients/:id/studies',
    {
      config: read,
      schema: {
        tags,
        summary: 'Studies',
        params: IdParams,
        response: { 200: Type.Array(Study), ...errorResponses },
      },
    },
    async (request) => service.listStudies(request, deps, request.params.id),
  );

  app.post(
    '/v1/patients/:id/studies',
    {
      config: { permission: 'clinical.write' },
      schema: {
        tags,
        summary: 'Add a study (file, link or physical)',
        params: IdParams,
        body: StudyBody,
        response: { 201: Study, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(await service.createStudy(request, deps, request.params.id, request.body)),
  );

  app.delete(
    '/v1/studies/:id',
    {
      config: { permission: 'clinical.write' },
      schema: {
        tags,
        summary: 'Delete a study',
        params: IdParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await service.deleteStudy(request, request.params.id);
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/v1/patients/:id/media',
    {
      config: read,
      schema: {
        tags,
        summary: 'Photos and videos',
        params: IdParams,
        response: { 200: Type.Array(PatientMedia), ...errorResponses },
      },
    },
    async (request) => service.listMedia(request, deps, request.params.id),
  );

  app.post(
    '/v1/patients/:id/media',
    {
      config: read,
      schema: {
        tags,
        summary: 'Attach a photo or video',
        params: IdParams,
        body: PatientMediaBody,
        response: { 201: PatientMedia, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await service.addMedia(request, deps, request.params.id, request.body)),
  );

  app.delete(
    '/v1/media/:id',
    {
      config: read,
      schema: {
        tags,
        summary: 'Remove a photo or video',
        params: IdParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await service.deleteMedia(request, request.params.id);
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/v1/patients/:id/consents',
    {
      config: read,
      schema: {
        tags,
        summary: 'Signed consents',
        params: IdParams,
        response: { 200: Type.Array(Consent), ...errorResponses },
      },
    },
    async (request) => service.listConsents(request, deps, request.params.id),
  );

  app.post(
    '/v1/patients/:id/consents',
    {
      config: read,
      schema: {
        tags,
        summary: 'Record a signed consent',
        params: IdParams,
        body: ConsentBody,
        response: { 201: Consent, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(await service.addConsent(request, deps, request.params.id, request.body)),
  );

  app.get(
    '/v1/patients/:id/timeline',
    {
      config: read,
      schema: {
        tags,
        summary: 'Unified timeline',
        params: IdParams,
        querystring: Type.Object({ kinds: Type.Optional(Type.String({ maxLength: 120 })) }),
        response: { 200: Type.Array(TimelineEntry), ...errorResponses },
      },
    },
    async (request) =>
      service.timeline(
        request,
        request.params.id,
        request.query.kinds
          ?.split(',')
          .filter((k) => (TIMELINE_KINDS as readonly string[]).includes(k)),
      ),
  );
};

export default clinicalRoutes;
