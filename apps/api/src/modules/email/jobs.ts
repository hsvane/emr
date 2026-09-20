/**
 * Email jobs (spec §11.6, §12.6): `email.send` delivers templated email off the request path
 * (invitations, password resets); the OTP and the test email stay synchronous because the caller
 * needs the outcome. The weekly cron trims `email_log`.
 */
import { lt } from 'drizzle-orm';

import { emailLog } from '@mjolnir/db/schema/tenant';
import type { EmailParams, EmailTemplate } from '@mjolnir/email-templates';

import { defineCron, defineJob } from '../../lib/jobs-registry.js';
import { sendEmail } from '../../lib/mailer.js';

export const EMAIL_LOG_RETENTION_DAYS = 90;

export interface EmailSendPayload extends Record<string, unknown> {
  to: string;
  template: EmailTemplate;
  locale: string;
  params?: EmailParams;
  force?: 'tenant' | 'platform';
}

export const emailSend = defineJob<EmailSendPayload>({
  name: 'email.send',
  queue: 'email',
  maxAttempts: 3,
  async handler(ctx, payload, job) {
    const outcome = await sendEmail(
      { mailers: job.services.mailers, config: job.services.config },
      ctx,
      {
        to: payload.to,
        template: payload.template,
        locale: payload.locale,
        ...(payload.params ? { params: payload.params } : {}),
        ...(payload.force ? { force: payload.force } : {}),
      },
    );
    // A failed delivery is recorded in `email_log`; the queue retries the job.
    if (outcome.status === 'failed') throw new Error(outcome.error ?? 'email delivery failed');
  },
});

export const emailLogCleanup = defineCron({
  key: 'email_log.cleanup',
  scope: 'tenant',
  queue: 'maintenance',
  schedule: '@weekly',
  configurable: true,
  tenantAdjustable: false,
  description: 'Removes email log entries older than ninety days.',
  async handler(ctx) {
    const cutoff = new Date(Date.now() - EMAIL_LOG_RETENTION_DAYS * 24 * 3600 * 1000);
    await ctx.db.write.delete(emailLog).where(lt(emailLog.createdAt, cutoff));
    ctx.log.info({ cutoff }, 'email log trimmed');
  },
});

export default { jobs: [emailSend], crons: [emailLogCleanup] };
