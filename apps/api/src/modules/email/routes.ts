/** `/v1/email/*` (spec §11.6): test email and delivery log; both need `email.manage`. */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';

import { EmailLogEntry, Paginated } from '@mjolnir/schemas';

import { EmailLogQuery, TestEmailBody, TestEmailResult } from './schemas.js';
import { emailLogCursor, list, sendTestEmail } from './service.js';
import { errorResponses, ref } from '../../lib/schemas.js';

const emailRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.addSchema(TestEmailResult);
  const codec = emailLogCursor(app.apiConfig.config.SECURITY_STATE_SECRET);

  app.get(
    '/v1/email/log',
    {
      config: { permission: 'email.manage' },
      schema: {
        tags: ['email'],
        summary: 'List sent and failed emails',
        querystring: EmailLogQuery,
        response: { 200: Paginated(ref(EmailLogEntry)), ...errorResponses },
      },
    },
    async (request) => list(request.ctx.db.read, codec, request.query),
  );

  app.post(
    '/v1/email/test',
    {
      config: { permission: 'email.manage' },
      schema: {
        tags: ['email'],
        summary: 'Send a test email over the tenant SMTP settings',
        description:
          'Uses the tenant SMTP settings even when unverified and never falls back to the platform SMTP. A successful send stores `email.smtp.verified_at`. Requires step-up.',
        body: TestEmailBody,
        response: { 200: ref(TestEmailResult), ...errorResponses },
      },
    },
    async (request) => {
      request.ctx.requireStepUp();
      return sendTestEmail(request, request.body.to);
    },
  );
};

export default emailRoutes;
