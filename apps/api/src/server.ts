/**
 * Builds the Fastify instance (spec §4.5). `main.ts` listens on it, tests inject into it and
 * `openapi.ts` reads its OpenAPI document; none of them need a network port. The data layer is
 * optional so that the OpenAPI emit and the unit tests run without a database; tenant-scoped
 * routes answer 503 until one is attached.
 */
import cookie from '@fastify/cookie';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify, {
  LogController,
  type FastifyInstance,
  type RawReplyDefaultExpression,
  type RawRequestDefaultExpression,
  type RawServerDefault,
} from 'fastify';
import type { Logger } from 'pino';

import {
  ApiKey,
  CatalogEntry,
  CronPreview,
  CronRun,
  CronSummary,
  DeadLetterDto,
  EmailLogEntry,
  FileRecord,
  Invitation,
  JobsOverview,
  MfaMethod,
  NextStep,
  Organization,
  Patient,
  PatientSummary,
  QueueStatsDto,
  Role,
  Round,
  SessionSummary,
  ScheduledTask,
  SurgeryCase,
  Task,
  TaskType,
  Tenant,
  TenantMigrationRun,
  User,
} from '@mjolnir/schemas';
import { createStorageDriver, type StorageDriver } from '@mjolnir/storage';

import { REPO_ROOT, trustProxyOption, type ApiConfig } from './config.js';
import type { DataLayer } from './db.js';
import { registry } from './jobs/index.js';
import { cookiePolicy } from './lib/cookies.js';
import { appEvents } from './lib/events.js';
import { createSmtpMailerFactory, type MailerFactory } from './lib/mailer.js';
import { bindJobQueue } from './lib/metrics.js';
import { notConfiguredMfaSender, type MfaSender } from './lib/mfa-sender.js';
import { startPerfRefresh } from './lib/perf-settings.js';
import { startPlatformConfig } from './lib/platform-config.js';
import { Problem, ProblemFieldError } from './lib/problem.js';
import { subscribeTenantRegistry } from './lib/tenant-registry.js';
import type { Loggers } from './logging/logger.js';
import aiModule from './modules/ai/index.js';
import apiKeysModule from './modules/api-keys/index.js';
import auditModule from './modules/audit/index.js';
import authModule from './modules/auth/index.js';
import clientReportsModule from './modules/client-reports/index.js';
import clinicalModule from './modules/clinical/index.js';
import dashboardModule from './modules/dashboard/index.js';
import devModule from './modules/dev/index.js';
import emailModule from './modules/email/index.js';
import filesModule from './modules/files/index.js';
import healthModule from './modules/health/index.js';
import inboxModule from './modules/inbox/index.js';
import integrationsModule from './modules/integrations/index.js';
import invitationsModule from './modules/invitations/index.js';
import jobsModule from './modules/jobs/index.js';
import platformJobsRoutes from './modules/jobs/platform-routes.js';
import metricsModule from './modules/metrics/index.js';
import organizationsModule from './modules/organizations/index.js';
import patientsModule from './modules/patients/index.js';
import postopModule from './modules/postop/index.js';
import publicModule from './modules/public/index.js';
import reportsModule from './modules/reports/index.js';
import rolesModule from './modules/roles/index.js';
import roundsModule from './modules/rounds/index.js';
import settingsModule from './modules/settings/index.js';
import tenantsModule from './modules/tenants/index.js';
import translationsModule from './modules/translations/index.js';
import usersModule from './modules/users/index.js';
import whatsappModule from './modules/whatsapp/index.js';
import authPlugin from './plugins/auth.js';
import ctxPlugin from './plugins/ctx.js';
import errorHandlerPlugin from './plugins/error-handler.js';
import rateLimitPlugin from './plugins/rate-limit.js';
import requestIdPlugin, { genReqId } from './plugins/request-id.js';
import requestLogPlugin from './plugins/request-log.js';
import routePolicyPlugin from './plugins/route-policy.js';
import securityPlugin from './plugins/security.js';
import swaggerPlugin from './plugins/swagger.js';
import { createStores, type Stores } from './stores/index.js';

/** Request bodies larger than this are refused with 413 (file uploads use their own route scope). */
const BODY_LIMIT_BYTES = 1024 * 1024;

export interface BuildServerOptions {
  apiConfig: ApiConfig;
  loggers: Loggers;
  /** System router and tenant manager (spec §7); omitted by `openapi.ts` and DB-less tests. */
  data?: DataLayer;
  /** Defaults to SMTP transports from `SMTP_*` and tenant settings; tests pass capturing ones. */
  mailers?: MailerFactory;
  /** Defaults to the not-configured sender until the Meta integrations exist (spec §9.4). */
  mfaSender?: MfaSender;
  /** Defaults to the driver selected by `STORAGE_*`; tests pass a local driver on a temp root. */
  storage?: StorageDriver;
  /** `false` disables the under-pressure thresholds (integration tests); defaults to `true`. */
  loadShedding?: boolean;
  /**
   * Store bundle (spec §12.1). Defaults to `createStores` for this process (closed with the
   * server); the worker and the test harness pass their own and keep ownership.
   */
  stores?: Stores;
}

export type App = FastifyInstance<
  RawServerDefault,
  RawRequestDefaultExpression,
  RawReplyDefaultExpression,
  Logger,
  TypeBoxTypeProvider
>;

export async function buildServer({
  apiConfig,
  loggers,
  data,
  mailers,
  mfaSender,
  storage,
  loadShedding,
  stores: givenStores,
}: BuildServerOptions): Promise<App> {
  const { config } = apiConfig;
  const stores =
    givenStores ??
    (await createStores({ config, log: loggers.logger, service: 'api', data: data ?? null }));
  // SMTP, storage, Meta, AI, translation and policy values are platform settings (spec §5.3):
  // load them before anything below reads `config`. `.primary` (CLAUDE.md rule 4): the value
  // just written by `PUT /v1/settings` must be visible at once, a lagging replica would not.
  const stopPlatformConfig = data
    ? await startPlatformConfig({
        config,
        db: data.system.primary,
        keys: data.keys,
        log: loggers.logger,
      })
    : () => undefined;

  const app = Fastify({
    loggerInstance: loggers.logger,
    genReqId,
    requestIdHeader: false,
    // Request lines come from the request-log plugin (spec §17.1), not from Fastify's own.
    logController: new LogController({
      requestIdLogLabel: 'requestId',
      disableRequestLogging: true,
    }),
    trustProxy: trustProxyOption(config.SECURITY_TRUST_PROXY),
    bodyLimit: BODY_LIMIT_BYTES,
    // Signed tokens travel in path params (`/files/<token>`); the default of 100 is too short.
    routerOptions: { maxParamLength: 1024 },
    // TypeBox schemas are plain JSON Schema, so Fastify's Ajv validates them: it resolves the
    // shared `$id` schemas, coerces query/params and reports the failing keyword as the field
    // error `code` (spec §10.3).
    ajv: {
      customOptions: {
        coerceTypes: 'array',
        allErrors: true,
        removeAdditional: false,
      },
    },
  }).withTypeProvider<TypeBoxTypeProvider>();

  app.decorate('apiConfig', apiConfig);
  app.decorate('loggers', loggers);
  app.decorate('loadShedding', loadShedding ?? true);
  app.decorate('data', data ?? null);
  app.decorate('stores', stores);
  app.decorate('registry', registry);
  app.decorate('cache', stores.cache);
  app.decorate('rateLimitStore', stores.rateLimit);
  app.decorate('sessions', stores.sessions);
  app.decorate('cookies', cookiePolicy(config));
  app.decorate('mailers', mailers ?? createSmtpMailerFactory(config));
  app.decorate('mfaSender', mfaSender ?? notConfiguredMfaSender());
  app.decorate('storage', storage ?? createStorageDriver(config, { baseDir: REPO_ROOT }));
  // `job_queue_depth` (spec §17, Stage 9): collected on scrape from the live queue, not cached.
  bindJobQueue(stores.queue);
  // Settings changes made by another process reach this one through the bus (spec §11.4).
  const unsubscribe = stores.bus.subscribe('platform:settings', (payload) => {
    appEvents.emit('platform:settings', payload as { key: string });
  });
  app.addHook('onClose', async () => {
    stopPlatformConfig();
    unsubscribe();
    if (!givenStores) await stores.close();
    await app.mailers.close();
  });
  if (data) {
    // `perf.*` thresholds live in the platform settings of the system database (spec §17.5).
    const stopPerfRefresh = startPerfRefresh({ db: data.system.read, log: loggers.logger });
    // Registry changes made by another process (provisioning in the worker) drop the cached
    // tenant here too (spec §6.5).
    const stopRegistry = subscribeTenantRegistry({ data, stores });
    app.addHook('onClose', async () => {
      stopPerfRefresh();
      stopRegistry();
    });
  }
  app.addSchema(ProblemFieldError);
  app.addSchema(Problem);
  // Shared DTOs referenced by several modules (spec §10.2); each registered exactly once.
  for (const dto of [
    User,
    Role,
    Invitation,
    ApiKey,
    MfaMethod,
    SessionSummary,
    FileRecord,
    EmailLogEntry,
    CronSummary,
    CronRun,
    CronPreview,
    TaskType,
    Task,
    ScheduledTask,
    QueueStatsDto,
    DeadLetterDto,
    JobsOverview,
    Tenant,
    TenantMigrationRun,
    Organization,
    CatalogEntry,
    NextStep,
    Patient,
    PatientSummary,
    Round,
    SurgeryCase,
  ]) {
    app.addSchema(dto);
  }

  await app.register(routePolicyPlugin);
  await app.register(requestIdPlugin);
  await app.register(errorHandlerPlugin);
  await app.register(securityPlugin);
  await app.register(cookie);
  await app.register(ctxPlugin);
  await app.register(authPlugin);
  await app.register(rateLimitPlugin);
  await app.register(requestLogPlugin);
  await app.register(swaggerPlugin);

  await app.register(healthModule);
  await app.register(publicModule);
  await app.register(clientReportsModule);
  await app.register(authModule);
  await app.register(invitationsModule);
  await app.register(usersModule);
  await app.register(rolesModule);
  await app.register(apiKeysModule);
  await app.register(auditModule);
  await app.register(settingsModule);
  await app.register(filesModule);
  await app.register(emailModule);
  await app.register(integrationsModule);
  await app.register(inboxModule);
  await app.register(translationsModule);
  await app.register(organizationsModule);
  await app.register(patientsModule);
  await app.register(clinicalModule);
  await app.register(roundsModule);
  await app.register(postopModule);
  await app.register(whatsappModule);
  await app.register(reportsModule);
  await app.register(jobsModule);
  await app.register(dashboardModule);
  // Always mounted: `platform.ai.enabled` is a live setting, so the module itself answers 404
  // while it is off (spec §11.7) and starts serving as soon as it is switched on.
  await app.register(aiModule);
  if (config.LOG_METRICS_TOKEN) {
    // Empty token disables the route entirely (spec §5.3), not just its auth check.
    await app.register(metricsModule);
  }
  if (config.TENANCY_MODE === 'multi') {
    // `/platform/*` exists only when there are tenants to manage (spec §10.1).
    await app.register(tenantsModule);
    await app.register(platformJobsRoutes);
  }
  if (config.APP_ENV === 'development') {
    await app.register(devModule);
  }

  return app;
}
