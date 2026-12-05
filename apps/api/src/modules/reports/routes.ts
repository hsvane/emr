/**
 * Program reports (plan/19). The contact-list CSV is the task `patients.contacts_export`
 * (`POST /v1/tasks`), so large lists never block a request.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';

import { AgeReport, ProgramReport, ReportQuery } from '@mjolnir/schemas';

import * as service from './service.js';
import { errorResponses } from '../../lib/schemas.js';

const reportsRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.get(
    '/v1/reports/program',
    {
      config: { permission: 'reports.read' },
      schema: {
        tags: ['reports'],
        summary: 'Seen, operated, procedures, holds, Not operated and complications',
        querystring: ReportQuery,
        response: { 200: ProgramReport, ...errorResponses },
      },
    },
    async (request) => service.programReport(request.ctx, request.query),
  );

  app.get(
    '/v1/reports/ages',
    {
      config: { permission: 'reports.read' },
      schema: {
        tags: ['reports'],
        summary: 'Patients with their age and the count per age range',
        querystring: ReportQuery,
        response: { 200: AgeReport, ...errorResponses },
      },
    },
    async (request) => service.ageReport(request.ctx, request.query),
  );
};

export default reportsRoutes;
