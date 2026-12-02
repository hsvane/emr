/**
 * The job registry of the API (spec §12.6): every module's `jobs.ts` in one place, shared by the
 * server (enqueue, panel) and the worker (dispatch, scheduler).
 */
import { createRegistry } from '../lib/jobs-registry.js';
import aiJobs from '../modules/ai/jobs.js';
import auditJobs from '../modules/audit/jobs.js';
import authJobs from '../modules/auth/jobs.js';
import cryptoJobs from '../modules/crypto/jobs.js';
import emailJobs from '../modules/email/jobs.js';
import filesJobs from '../modules/files/jobs.js';
import healthJobs from '../modules/health/jobs.js';
import inboxJobs from '../modules/inbox/jobs.js';
import integrationsJobs from '../modules/integrations/jobs.js';
import jobsModuleJobs from '../modules/jobs/jobs.js';
import reportsJobs from '../modules/reports/jobs.js';
import tenantsJobs from '../modules/tenants/jobs.js';
import translationsJobs from '../modules/translations/jobs.js';
import usersJobs from '../modules/users/jobs.js';
import whatsappJobs from '../modules/whatsapp/jobs.js';

export const registry = createRegistry([
  authJobs,
  auditJobs,
  filesJobs,
  emailJobs,
  usersJobs,
  healthJobs,
  jobsModuleJobs,
  tenantsJobs,
  integrationsJobs,
  inboxJobs,
  cryptoJobs,
  aiJobs,
  translationsJobs,
  whatsappJobs,
  reportsJobs,
]);
