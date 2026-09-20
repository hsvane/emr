/** `GET /v1/dashboard`: the home page counts; any session, sections filtered by permission. */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';

import { Dashboard } from './schemas.js';
import { dashboard } from './service.js';
import { errorResponses, ref } from '../../lib/schemas.js';
import { AuditEntry } from '../audit/schemas.js';

const dashboardRoutes: FastifyPluginAsyncTypebox = async (app) => {
  // Encapsulated plugin: the audit module's registration of the shared schema is not visible here.
  app.addSchema(AuditEntry);
  app.addSchema(Dashboard);
  app.get(
    '/v1/dashboard',
    {
      config: { session: true },
      schema: {
        tags: ['dashboard'],
        summary: 'Home page counts and recent activity',
        response: { 200: ref(Dashboard), ...errorResponses },
      },
    },
    async (request) => dashboard(request.ctx),
  );
};

export default dashboardRoutes;
