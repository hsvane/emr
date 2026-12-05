/**
 * Post-op, review days, follow-up rules and protocols (plan/17). Writes on cases need
 * `postop.write`; organization configuration needs `catalogs.manage`; reads `patients.read` or
 * `rounds.read`. Scope is checked in the service.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import {
  FollowupRule,
  FollowupRulesBody,
  Id,
  OperativeNoteBody,
  OrgConfigQuery,
  PacuNoteBody,
  PatientProtocol,
  PostopCase,
  ProtocolBody,
  ProtocolStep,
  ReviewDay,
  ReviewDayBody,
  ReviewDayPatientsBody,
  ReviewDayQuery,
  UpdateReviewDayBody,
} from '@mjolnir/schemas';

import * as service from './service.js';
import { errorResponses } from '../../lib/schemas.js';
import { fileUrlDeps } from '../files/service.js';

const IdParams = Type.Object({ id: Id });
const tags = ['postop'];

const postopRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const deps = { config: app.apiConfig.config, urls: fileUrlDeps(app.apiConfig.config) };
  const write = { permission: 'postop.write' };

  app.get(
    '/v1/rounds/:id/postop',
    {
      config: { permission: 'rounds.read' },
      schema: {
        tags,
        summary: 'Post-op board of a round',
        params: IdParams,
        response: { 200: Type.Array(PostopCase), ...errorResponses },
      },
    },
    async (request) => service.roundPostop(request, deps, request.params.id),
  );

  app.post(
    '/v1/cases/:id/operative-note',
    {
      config: write,
      schema: {
        tags,
        summary: "Save the surgeon's operative note",
        params: IdParams,
        body: OperativeNoteBody,
        response: { 200: PostopCase, ...errorResponses },
      },
    },
    async (request) => service.saveOperativeNote(request, deps, request.params.id, request.body),
  );

  app.post(
    '/v1/cases/:id/pacu-notes',
    {
      config: write,
      schema: {
        tags,
        summary: 'Add a PACU note',
        params: IdParams,
        body: PacuNoteBody,
        response: { 200: PostopCase, ...errorResponses },
      },
    },
    async (request) => service.addPacuNote(request, deps, request.params.id, request.body),
  );

  app.post(
    '/v1/cases/:id/discharge',
    {
      config: write,
      schema: {
        tags,
        summary: 'Cleared for discharge (creates the follow-up next steps)',
        params: IdParams,
        response: { 200: PostopCase, ...errorResponses },
      },
    },
    async (request) => service.discharge(request, deps, request.params.id),
  );

  app.get(
    '/v1/review-days',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Upcoming group review days',
        querystring: ReviewDayQuery,
        response: { 200: Type.Array(ReviewDay), ...errorResponses },
      },
    },
    async (request) => service.listReviewDays(request, deps, request.query),
  );

  app.post(
    '/v1/review-days',
    {
      config: write,
      schema: {
        tags,
        summary: 'Create a group review day',
        body: ReviewDayBody,
        response: { 201: ReviewDay, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await service.createReviewDay(request, deps, request.body)),
  );

  app.patch(
    '/v1/review-days/:id',
    {
      config: write,
      schema: {
        tags,
        summary: 'Update a review day',
        params: IdParams,
        body: UpdateReviewDayBody,
        response: { 200: ReviewDay, ...errorResponses },
      },
    },
    async (request) => service.updateReviewDay(request, deps, request.params.id, request.body),
  );

  app.put(
    '/v1/review-days/:id/patients',
    {
      config: write,
      schema: {
        tags,
        summary: 'Patients of a review day',
        params: IdParams,
        body: ReviewDayPatientsBody,
        response: { 200: ReviewDay, ...errorResponses },
      },
    },
    async (request) => service.putReviewDayPatients(request, deps, request.params.id, request.body),
  );

  app.get(
    '/v1/followup-rules',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Follow-up rules of an organization',
        querystring: OrgConfigQuery,
        response: { 200: Type.Array(FollowupRule), ...errorResponses },
      },
    },
    async (request) => service.listRules(request, request.query.organizationId),
  );

  app.put(
    '/v1/followup-rules',
    {
      config: { permission: 'catalogs.manage' },
      schema: {
        tags,
        summary: 'Replace the follow-up rules of an organization',
        body: FollowupRulesBody,
        response: { 200: Type.Array(FollowupRule), ...errorResponses },
      },
    },
    async (request) => service.putRules(request, request.body),
  );

  app.get(
    '/v1/protocols',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Treatment protocol (organization override or ACPA default)',
        querystring: OrgConfigQuery,
        response: { 200: Type.Array(ProtocolStep), ...errorResponses },
      },
    },
    async (request) => service.listProtocol(request, request.query.organizationId),
  );

  app.put(
    '/v1/protocols',
    {
      config: { permission: 'catalogs.manage' },
      schema: {
        tags,
        summary: "Replace an organization's protocol",
        body: ProtocolBody,
        response: { 200: Type.Array(ProtocolStep), ...errorResponses },
      },
    },
    async (request) => service.putProtocol(request, request.body),
  );

  app.get(
    '/v1/patients/:id/protocol',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Treatment path of a patient',
        params: IdParams,
        response: { 200: PatientProtocol, ...errorResponses },
      },
    },
    async (request) => service.patientProtocol(request, request.params.id),
  );
};

export default postopRoutes;
