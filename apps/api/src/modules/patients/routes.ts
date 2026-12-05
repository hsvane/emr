/**
 * `/v1/patients`, `/v1/next-steps`, `/v1/external-providers`, `/v1/saved-lists` (plan/15).
 * Every route filters by the caller's org scope in the service.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import {
  CandidacyBody,
  CandidacyEvent,
  ContactsBody,
  CreatePatientBody,
  ExternalProvider,
  ExternalProviderBody,
  Id,
  NextStep,
  NextStepBody,
  Paginated,
  Patient,
  PatientAllergy,
  PatientAllergyBody,
  PatientChart,
  PatientCondition,
  PatientConditionBody,
  PatientContact,
  PatientIdentifier,
  PatientIdentifierBody,
  PatientListQuery,
  PatientSaved,
  PatientSummary,
  SavedList,
  SavedListBody,
  UpdateNextStepBody,
  UpdatePatientBody,
} from '@mjolnir/schemas';

import * as service from './service.js';
import { cursorCodec } from '../../lib/cursor.js';
import { errorResponses, NoContent, ref } from '../../lib/schemas.js';
import { fileUrlDeps } from '../files/service.js';

const IdParams = Type.Object({ id: Id });
const ChildParams = Type.Object({ id: Id, childId: Id });
const tags = ['patients'];

const patientsRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const cursor = cursorCodec(app.apiConfig.config.SECURITY_STATE_SECRET, 'patients');
  const urls = fileUrlDeps(app.apiConfig.config);

  app.get(
    '/v1/patients',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Patients (smart lists, filters, search)',
        querystring: PatientListQuery,
        response: { 200: Paginated(ref(PatientSummary)), ...errorResponses },
      },
    },
    async (request) => service.list(request, cursor, urls, request.query),
  );

  app.post(
    '/v1/patients',
    {
      config: { permission: 'patients.write' },
      schema: {
        tags,
        summary: 'Register a patient',
        body: CreatePatientBody,
        response: { 201: PatientSaved, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await service.create(request, urls, request.body)),
  );

  app.get(
    '/v1/patients/:id',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Patient chart',
        params: IdParams,
        response: { 200: PatientChart, ...errorResponses },
      },
    },
    async (request) => service.chart(request, urls, request.params.id),
  );

  app.patch(
    '/v1/patients/:id',
    {
      config: { permission: 'patients.write' },
      schema: {
        tags,
        summary: 'Update demographics',
        params: IdParams,
        body: UpdatePatientBody,
        response: { 200: PatientSaved, ...errorResponses },
      },
    },
    async (request) => service.update(request, urls, request.params.id, request.body),
  );

  app.delete(
    '/v1/patients/:id',
    {
      config: { permission: 'patients.delete' },
      schema: {
        tags,
        summary: 'Delete a patient (soft)',
        params: IdParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await service.remove(request, request.params.id);
      return reply.code(204).send(null);
    },
  );

  app.put(
    '/v1/patients/:id/contacts',
    {
      config: { permission: 'patients.write' },
      schema: {
        tags,
        summary: 'Replace contacts',
        params: IdParams,
        body: ContactsBody,
        response: {
          200: Type.Object({
            contacts: Type.Array(PatientContact),
            warnings: Type.Array(Type.String()),
          }),
          ...errorResponses,
        },
      },
    },
    async (request) => service.putContacts(request, request.params.id, request.body),
  );

  app.post(
    '/v1/patients/:id/conditions',
    {
      config: { permission: 'patients.write' },
      schema: {
        tags,
        summary: 'Add a diagnosis',
        params: IdParams,
        body: PatientConditionBody,
        response: { 201: PatientCondition, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await service.addCondition(request, request.params.id, request.body)),
  );

  app.put(
    '/v1/patients/:id/conditions/:childId',
    {
      config: { permission: 'patients.write' },
      schema: {
        tags,
        summary: 'Update a diagnosis',
        params: ChildParams,
        body: PatientConditionBody,
        response: { 200: PatientCondition, ...errorResponses },
      },
    },
    async (request) =>
      service.updateCondition(request, request.params.id, request.params.childId, request.body),
  );

  for (const [segment, kind] of [
    ['conditions', 'condition'],
    ['allergies', 'allergy'],
    ['identifiers', 'identifier'],
  ] as const) {
    app.delete(
      `/v1/patients/:id/${segment}/:childId`,
      {
        config: { permission: 'patients.write' },
        schema: {
          tags,
          summary: `Delete a ${kind}`,
          params: ChildParams,
          response: { 204: NoContent, ...errorResponses },
        },
      },
      async (request, reply) => {
        await service.deleteChild(request, request.params.id, kind, request.params.childId);
        return reply.code(204).send(null);
      },
    );
  }

  app.post(
    '/v1/patients/:id/allergies',
    {
      config: { permission: 'patients.write' },
      schema: {
        tags,
        summary: 'Add an allergy',
        params: IdParams,
        body: PatientAllergyBody,
        response: { 201: PatientAllergy, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await service.addAllergy(request, request.params.id, request.body)),
  );

  app.post(
    '/v1/patients/:id/identifiers',
    {
      config: { permission: 'patients.write' },
      schema: {
        tags,
        summary: 'Add an identifier',
        params: IdParams,
        body: PatientIdentifierBody,
        response: { 201: PatientIdentifier, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await service.addIdentifier(request, request.params.id, request.body)),
  );

  app.post(
    '/v1/patients/:id/candidacy',
    {
      // `patients.write` or `screening.run`, checked in the service.
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Change candidacy status',
        params: IdParams,
        body: CandidacyBody,
        response: { 200: ref(Patient), ...errorResponses },
      },
    },
    async (request) => service.changeCandidacy(request, urls, request.params.id, request.body),
  );

  app.get(
    '/v1/patients/:id/candidacy',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Candidacy history',
        params: IdParams,
        response: { 200: Type.Array(CandidacyEvent), ...errorResponses },
      },
    },
    async (request) => service.history(request, request.params.id),
  );

  app.get(
    '/v1/patients/:id/next-steps',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Next steps of a patient',
        params: IdParams,
        response: { 200: Type.Array(ref(NextStep)), ...errorResponses },
      },
    },
    async (request) => service.listSteps(request, request.params.id),
  );

  app.post(
    '/v1/patients/:id/next-steps',
    {
      // `patients.write` or `clinical.write`, checked in the service.
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Add a next step',
        params: IdParams,
        body: NextStepBody,
        response: { 201: ref(NextStep), ...errorResponses },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await service.createStep(request, request.params.id, request.body)),
  );

  app.patch(
    '/v1/next-steps/:id',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Update or close a next step',
        params: IdParams,
        body: UpdateNextStepBody,
        response: { 200: ref(NextStep), ...errorResponses },
      },
    },
    async (request) => service.updateStep(request, request.params.id, request.body),
  );

  app.get(
    '/v1/external-providers',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'External providers',
        querystring: Type.Object({ organizationId: Type.Optional(Id) }),
        response: { 200: Type.Array(ExternalProvider), ...errorResponses },
      },
    },
    async (request) => service.providers(request, request.query.organizationId),
  );

  app.post(
    '/v1/external-providers',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Add an external provider',
        body: ExternalProviderBody,
        response: { 201: ExternalProvider, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await service.createProvider(request, request.body)),
  );

  app.get(
    '/v1/saved-lists',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Saved smart lists',
        response: { 200: Type.Array(SavedList), ...errorResponses },
      },
    },
    async (request) => service.listSaved(request),
  );

  app.post(
    '/v1/saved-lists',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Save the current filters as a list',
        body: SavedListBody,
        response: { 201: SavedList, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await service.createSaved(request, request.body)),
  );

  app.delete(
    '/v1/saved-lists/:id',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Delete a saved list',
        params: IdParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await service.deleteSaved(request, request.params.id);
      return reply.code(204).send(null);
    },
  );
};

export default patientsRoutes;
