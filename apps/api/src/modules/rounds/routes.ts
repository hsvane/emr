/**
 * Surgery rounds, screening and OR planning routes (plan/16). Reads need `rounds.read`; setup
 * `rounds.manage`; the screening board `screening.run`; the OR board `planning.manage`. Every
 * handler also checks the round's organization against the caller's scope (404 outside it).
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import {
  AdvanceBody,
  ArriveBody,
  CandidatesBody,
  CardBody,
  CardLookupParams,
  CoverBody,
  StationStateBody,
  CreateRoundBody,
  DailyPlan,
  DailyPlanQuery,
  DurationsBody,
  Id,
  MoveCaseBody,
  PlanningBoard,
  PlanningQuery,
  Round,
  RoundCandidate,
  RoundDocument,
  RoundDocumentBody,
  RoundListQuery,
  ScreeningBoard,
  ScreeningEntry,
  StationsBody,
  SurgeryCase,
  UpdateCaseBody,
  UpdateRoundBody,
} from '@mjolnir/schemas';

import * as planning from './planning.js';
import * as screening from './screening.js';
import * as service from './service.js';
import { errorResponses, NoContent, ref } from '../../lib/schemas.js';
import { fileUrlDeps } from '../files/service.js';

const IdParams = Type.Object({ id: Id });
const CandidateParams = Type.Object({ id: Id, patientId: Id });
const tags = ['rounds'];

const roundsRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const urls = fileUrlDeps(app.apiConfig.config);
  const read = { permission: 'rounds.read' };
  const manage = { permission: 'rounds.manage' };

  // --- rounds -------------------------------------------------------------------------------

  app.get(
    '/v1/rounds',
    {
      config: read,
      schema: {
        tags,
        summary: 'Surgery rounds in scope',
        querystring: RoundListQuery,
        response: { 200: Type.Array(ref(Round)), ...errorResponses },
      },
    },
    async (request) => service.list(request, request.query),
  );

  app.post(
    '/v1/rounds',
    {
      config: manage,
      schema: {
        tags,
        summary: 'Create a round',
        body: CreateRoundBody,
        response: { 201: ref(Round), ...errorResponses },
      },
    },
    async (request, reply) => reply.code(201).send(await service.create(request, request.body)),
  );

  app.get(
    '/v1/rounds/:id',
    {
      config: read,
      schema: {
        tags,
        summary: 'Get a round',
        params: IdParams,
        response: { 200: ref(Round), ...errorResponses },
      },
    },
    async (request) => service.get(request, request.params.id),
  );

  app.patch(
    '/v1/rounds/:id',
    {
      config: manage,
      schema: {
        tags,
        summary: 'Update a round',
        params: IdParams,
        body: UpdateRoundBody,
        response: { 200: ref(Round), ...errorResponses },
      },
    },
    async (request) => service.update(request, request.params.id, request.body),
  );

  app.put(
    '/v1/rounds/:id/durations',
    {
      config: manage,
      schema: {
        tags,
        summary: 'Standard minutes per procedure for this round',
        params: IdParams,
        body: DurationsBody,
        response: { 200: ref(Round), ...errorResponses },
      },
    },
    async (request) => service.putDurations(request, request.params.id, request.body),
  );

  app.put(
    '/v1/rounds/:id/stations',
    {
      config: manage,
      schema: {
        tags,
        summary: 'Replace the screening circuit',
        params: IdParams,
        body: StationsBody,
        response: { 200: ref(Round), ...errorResponses },
      },
    },
    async (request) => service.putStations(request, request.params.id, request.body),
  );

  app.post(
    '/v1/rounds/:id/stations/reset',
    {
      config: manage,
      schema: {
        tags,
        summary: 'Reset the circuit to the catalog defaults',
        params: IdParams,
        response: { 200: ref(Round), ...errorResponses },
      },
    },
    async (request) => service.resetStations(request, request.params.id),
  );

  // --- candidates ---------------------------------------------------------------------------

  app.get(
    '/v1/rounds/:id/candidates',
    {
      config: read,
      schema: {
        tags,
        summary: 'Candidates of the round',
        params: IdParams,
        response: { 200: Type.Array(RoundCandidate), ...errorResponses },
      },
    },
    async (request) => service.candidates(request, urls, request.params.id),
  );

  app.post(
    '/v1/rounds/:id/candidates',
    {
      // `rounds.manage` or `patients.write`, checked in the service.
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Preload candidates',
        params: IdParams,
        body: CandidatesBody,
        response: { 200: Type.Array(RoundCandidate), ...errorResponses },
      },
    },
    async (request) => service.addCandidates(request, urls, request.params.id, request.body),
  );

  app.delete(
    '/v1/rounds/:id/candidates/:patientId',
    {
      config: { permission: 'patients.read' },
      schema: {
        tags,
        summary: 'Remove a candidate',
        params: CandidateParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await service.removeCandidate(request, request.params.id, request.params.patientId);
      return reply.code(204).send(null);
    },
  );

  // --- screening ----------------------------------------------------------------------------

  app.get(
    '/v1/rounds/:id/screening',
    {
      config: read,
      schema: {
        tags,
        summary: 'Screening board',
        params: IdParams,
        response: { 200: ScreeningBoard, ...errorResponses },
      },
    },
    async (request) => screening.board(request, urls, request.params.id),
  );

  app.post(
    '/v1/rounds/:id/screening/arrive',
    {
      config: { permission: 'screening.run' },
      schema: {
        tags,
        summary: 'A candidate arrives or a patient walks in',
        params: IdParams,
        body: ArriveBody,
        response: { 200: ScreeningBoard, ...errorResponses },
      },
    },
    async (request) => screening.arrive(request, urls, request.params.id, request.body),
  );

  app.post(
    '/v1/screening-visits/:id/advance',
    {
      config: { permission: 'screening.run' },
      schema: {
        tags,
        summary: 'Next station, or finish Approved / On hold',
        params: IdParams,
        body: AdvanceBody,
        response: { 200: ScreeningBoard, ...errorResponses },
      },
    },
    async (request) => screening.advance(request, urls, request.params.id, request.body),
  );

  // --- Screening section (QR cards, stations) -----------------------------------------------

  app.get(
    '/v1/rounds/:id/screening/cards/:code',
    {
      config: { permission: 'screening.run' },
      schema: {
        tags,
        summary: 'The patient holding a QR card in this round',
        params: CardLookupParams,
        response: { 200: ScreeningEntry, ...errorResponses },
      },
    },
    async (request) => screening.byCard(request, urls, request.params.id, request.params.code),
  );

  app.get(
    '/v1/rounds/:id/screening/patients/:patientId',
    {
      config: { permission: 'screening.run' },
      schema: {
        tags,
        summary: 'A patient of the screening',
        params: CandidateParams,
        response: { 200: ScreeningEntry, ...errorResponses },
      },
    },
    async (request) =>
      screening.patientEntry(request, urls, request.params.id, request.params.patientId),
  );

  app.put(
    '/v1/screening-visits/:id/card',
    {
      config: { permission: 'screening.supervise' },
      schema: {
        tags,
        summary: 'Link another QR card to a visit, or unlink it',
        params: IdParams,
        body: CardBody,
        response: { 200: ScreeningEntry, ...errorResponses },
      },
    },
    async (request) => screening.setCard(request, urls, request.params.id, request.body),
  );

  app.put(
    '/v1/screening-visits/:id/station-state',
    {
      config: { permission: 'screening.supervise' },
      schema: {
        tags,
        summary: 'Mark a station of a visit as covered or pending (Supervisor)',
        params: IdParams,
        body: StationStateBody,
        response: { 200: ScreeningEntry, ...errorResponses },
      },
    },
    async (request) => screening.setStationState(request, urls, request.params.id, request.body),
  );

  app.post(
    '/v1/screening-visits/:id/cover',
    {
      config: { permission: 'screening.run' },
      schema: {
        tags,
        summary: 'A station was covered: next station',
        params: IdParams,
        body: CoverBody,
        response: { 200: ScreeningEntry, ...errorResponses },
      },
    },
    async (request) => screening.cover(request, urls, request.params.id, request.body),
  );

  // --- planning -----------------------------------------------------------------------------

  app.get(
    '/v1/rounds/:id/planning',
    {
      config: read,
      schema: {
        tags,
        summary: 'OR planning board',
        params: IdParams,
        querystring: PlanningQuery,
        response: { 200: PlanningBoard, ...errorResponses },
      },
    },
    async (request) => planning.planningBoard(request, urls, request.params.id, request.query.date),
  );

  app.put(
    '/v1/rounds/:id/planning',
    {
      config: { permission: 'planning.manage' },
      schema: {
        tags,
        summary: 'Move or schedule a case',
        params: IdParams,
        body: MoveCaseBody,
        response: { 200: PlanningBoard, ...errorResponses },
      },
    },
    async (request) => planning.move(request, urls, request.params.id, request.body),
  );

  app.patch(
    '/v1/cases/:id',
    {
      config: { permission: 'planning.manage' },
      schema: {
        tags,
        summary: 'Procedures, duration adjustment, Not operated / Done',
        params: IdParams,
        body: UpdateCaseBody,
        response: { 200: ref(SurgeryCase), ...errorResponses },
      },
    },
    async (request) => planning.updateCase(request, urls, request.params.id, request.body),
  );

  app.get(
    '/v1/rounds/:id/daily-plan',
    {
      config: read,
      schema: {
        tags,
        summary: 'Printable daily OR plan',
        params: IdParams,
        querystring: DailyPlanQuery,
        response: { 200: DailyPlan, ...errorResponses },
      },
    },
    async (request) => planning.dailyPlan(request, urls, request.params.id, request.query.date),
  );

  // --- documents ----------------------------------------------------------------------------

  app.get(
    '/v1/rounds/:id/documents',
    {
      config: read,
      schema: {
        tags,
        summary: 'Mission documents',
        params: IdParams,
        response: { 200: Type.Array(RoundDocument), ...errorResponses },
      },
    },
    async (request) => service.documents(request, urls, request.params.id),
  );

  app.post(
    '/v1/rounds/:id/documents',
    {
      config: manage,
      schema: {
        tags,
        summary: 'Attach an uploaded file as a document',
        params: IdParams,
        body: RoundDocumentBody,
        response: { 201: RoundDocument, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(await service.addDocument(request, urls, request.params.id, request.body)),
  );

  app.delete(
    '/v1/round-documents/:id',
    {
      config: manage,
      schema: {
        tags,
        summary: 'Remove a document',
        params: IdParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await service.removeDocument(request, request.params.id);
      return reply.code(204).send(null);
    },
  );
};

export default roundsRoutes;
