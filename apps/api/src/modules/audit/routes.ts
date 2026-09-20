/**
 * `GET /v1/audit` (spec §11.3): the tenant's audit trail, newest first, filtered by actor,
 * action, entity and date range. Permission `audit.read`.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';

import { Paginated } from '@mjolnir/schemas';

import { AuditEntry, AuditListQuery } from './schemas.js';
import { auditCursor, listAudit } from './service.js';
import { errorResponses, ref } from '../../lib/schemas.js';

const auditRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.addSchema(AuditEntry);
  const codec = auditCursor(app.apiConfig.config.SECURITY_STATE_SECRET);

  app.get(
    '/v1/audit',
    {
      config: { permission: 'audit.read' },
      schema: {
        tags: ['audit'],
        summary: 'List audit entries',
        querystring: AuditListQuery,
        response: { 200: Paginated(ref(AuditEntry)), ...errorResponses },
      },
    },
    async (request) => listAudit(request.ctx.db.read, codec, request.query),
  );
};

export default auditRoutes;
