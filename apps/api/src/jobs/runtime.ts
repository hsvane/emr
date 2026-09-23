/**
 * Job runtime (spec §12.5, §12.6): the worker side of the queue. It resolves the tenant of a
 * queued job, builds a `RequestContext` for it (anonymous principal, the job actor on audit
 * entries) and dispatches by name: module jobs from the registry, `cron.run` through the cron
 * wrapper that keeps `cron_runs` and the platform state, `tasks.run` through the task wrapper
 * that drives the `tasks` row (status, progress, cancel, result file). Independent of Fastify so
 * the worker process and the API (in the `single` topology) share it.
 */
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

import { eq } from 'drizzle-orm';
import type { Logger } from 'pino';

import type { MjolnirConfig } from '@mjolnir/config';
import { newId, TenantUnavailableError, type TenantRecord } from '@mjolnir/db';
import { cronSchedules, tenantCronState } from '@mjolnir/db/schema/platform';
import { cronRuns, scheduledTasks, tasks } from '@mjolnir/db/schema/tenant';
import { upsert } from '@mjolnir/db/sql';
import type { StorageDriver } from '@mjolnir/storage';

import type { DataLayer } from '../db.js';
import { pickSupported, type Principal, type RequestContext } from '../lib/context.js';
import {
  bindJobs,
  CRON_JOB,
  TASK_JOB,
  type CronJobPayload,
  type JobsRegistry,
  type TaskContext,
  type TaskJobPayload,
} from '../lib/jobs-registry.js';
import type { MailerFactory } from '../lib/mailer.js';
import { recordJob } from '../lib/metrics.js';
import { perf } from '../lib/perf.js';
import { AppError } from '../lib/problem.js';
import { createSettingsReader } from '../lib/settings.js';
import { createTenantStorage } from '../lib/storage.js';
import { recordJobSpan } from '../lib/tracing.js';
import { createAiRunner } from '../modules/ai/runner.js';
import { insertAuditEntry } from '../modules/audit/repository.js';
import { insertFile } from '../modules/files/repository.js';
import { sanitizeName } from '../modules/files/service.js';
import { prefixedCacheStore, tenantCachePrefix } from '../stores/cache-store.js';
import type { Stores } from '../stores/index.js';
import {
  errorMessage,
  QUEUES,
  type JobActor,
  type QueuedJob,
  type QueueName,
} from '../stores/job-queue.js';

/** Process services a job may need beyond `ctx` (spec §12.6); handlers receive them on the run info. */
export interface JobServices {
  config: MjolnirConfig;
  data: DataLayer;
  stores: Stores;
  mailers: MailerFactory;
  storage: StorageDriver;
  registry: JobsRegistry;
  log: Logger;
  /** `<hostname>:<pid>` of the process running the job; recorded on `cron_runs`. */
  workerId: string;
}

/** Queues where one tenant runs at most one job at a time per process (spec §12.5 fairness). */
export const FAIR_QUEUES: readonly QueueName[] = [
  'maintenance',
  'messaging',
  'translation',
  'tasks',
  'ai',
];

/** Topic names of the bus (spec §12.7); the SSE route relays the tenant ones. */
export const topics = {
  tenantCrons: (tenantId: string) => `tenant:${tenantId}:crons`,
  tenantTasks: (tenantId: string) => `tenant:${tenantId}:tasks`,
  tenantSettings: (tenantId: string) => `tenant:${tenantId}:settings`,
  tenantInbox: (tenantId: string) => `tenant:${tenantId}:inbox`,
  platformCrons: 'platform:crons',
};

export interface ContextOptions {
  requestId?: string | undefined;
  actor?: JobActor | undefined;
  jobId?: string;
  jobName?: string;
}

export interface JobRuntime {
  /** A context for `tenant` outside a request: jobs, crons, tasks and the scheduler use it. */
  contextFor(tenant: TenantRecord, options?: ContextOptions): Promise<RequestContext>;
  /** Runs one queued job to completion; throws when the job failed and the queue should retry. */
  dispatch(job: QueuedJob): Promise<void>;
  /** Registers the dispatcher on every queue. */
  start(): Promise<void>;
  /** Stops taking jobs and waits for the running ones (bounded by `graceMs`). */
  stop(graceMs?: number): Promise<void>;
  readonly services: JobServices;
}

/** Per-tenant serialisation on the fair queues; other queues run as concurrently as the backend allows. */
function createFairness() {
  const chains = new Map<string, Promise<void>>();
  return async function fair<T>(
    queue: QueueName,
    tenantId: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    if (!FAIR_QUEUES.includes(queue)) return fn();
    const key = `${queue}:${tenantId}`;
    const previous = chains.get(key) ?? Promise.resolve();
    const run = previous.then(fn, fn);
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    chains.set(key, settled);
    void settled.then(() => {
      if (chains.get(key) === settled) chains.delete(key);
    });
    return run;
  };
}

async function readAll(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export function createJobRuntime(services: JobServices): JobRuntime {
  const { config, data, stores, registry } = services;
  const supportedLocales = config.APP_SUPPORTED_LOCALES.split(',')
    .map((locale) => locale.trim())
    .filter(Boolean);
  const fair = createFairness();
  const running = new Set<Promise<void>>();
  let stopping = false;

  const contextFor: JobRuntime['contextFor'] = async (tenant, options = {}) => {
    const db = (await data.tenants.routerFor(tenant)).forRequest();
    const requestId = options.requestId ?? `job:${options.jobId ?? newId()}`;
    const actor: JobActor = options.actor ?? { actorType: 'system' };
    const principal: Principal = { kind: 'anonymous' };
    const log = services.log.child({
      requestId,
      tenantId: tenant.id,
      tenantSlug: tenant.slug,
      ...(options.jobId ? { jobId: options.jobId } : {}),
      ...(options.jobName ? { jobName: options.jobName } : {}),
    });
    const settings = createSettingsReader({
      db: db.read,
      keys: data.keys,
      cache: stores.cache,
      tenantId: tenant.id,
    });
    const locale = pickSupported(
      (await settings.get<string | null>('general.default_locale')) ?? config.APP_DEFAULT_LOCALE,
      supportedLocales,
    );
    const ctx: RequestContext = {
      requestId,
      tenant,
      db,
      principal,
      permissions: new Set(),
      locale,
      can: () => false,
      require(permission) {
        throw new AppError({ status: 403, code: 'forbidden', detail: permission });
      },
      requireStepUp() {
        throw new AppError({ status: 401, code: 'unauthorized' });
      },
      async audit(entry) {
        await insertAuditEntry(db.write, {
          actorType: actor.actorType,
          actorId: actor.actorId ?? null,
          impersonatorId: null,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId ?? null,
          before: entry.before ?? null,
          after: entry.after ?? null,
          ip: null,
          userAgent: null,
          requestId,
        });
      },
      jobs: bindJobs({
        queue: stores.queue,
        registry,
        tenantId: tenant.id,
        requestId,
        actor: () => actor,
      }),
      cache: prefixedCacheStore(stores.cache, tenantCachePrefix(tenant.id)),
      settings,
      storage: createTenantStorage(services.storage, tenant.id),
      ai: createAiRunner({ config, registry, stores, context: () => ctx }),
      log,
    };
    return ctx;
  };

  /** The tenant of a job, or `null` when the job must be dropped (unknown, suspended, deleting). */
  const tenantOf = async (job: QueuedJob): Promise<TenantRecord | null> => {
    const tenant = await data.tenants.resolve({ id: job.tenantId });
    const fields = { jobId: job.id, name: job.name, tenantId: job.tenantId };
    if (!tenant) {
      services.log.warn(fields, 'job dropped: tenant unknown');
      return null;
    }
    try {
      data.tenants.gate(tenant);
    } catch (err) {
      if (!(err instanceof TenantUnavailableError)) throw err;
      if (err.reason === 'suspended' || err.reason === 'deleting' || err.reason === 'not_found') {
        services.log.warn({ ...fields, reason: err.reason }, 'job dropped: tenant unavailable');
        return null;
      }
      // Provisioning or a schema behind: the queue retries later.
      throw err;
    }
    return tenant;
  };

  const runCron = async (ctx: RequestContext, job: QueuedJob): Promise<void> => {
    const payload = job.payload as CronJobPayload;
    const definition = registry.cron(payload.key);
    const startedAt = new Date();
    const scheduledFor = new Date(payload.scheduledFor);
    const log = ctx.log.child({ cron: payload.key, runId: payload.runId, origin: payload.origin });
    const [existing] = await ctx.db.write
      .select({ id: cronRuns.id })
      .from(cronRuns)
      .where(eq(cronRuns.id, payload.runId))
      .limit(1);
    if (existing) {
      await ctx.db.write
        .update(cronRuns)
        .set({
          status: 'running',
          startedAt,
          attempt: job.attempt,
          workerId: services.workerId,
          jobId: job.id,
          error: null,
        })
        .where(eq(cronRuns.id, payload.runId));
    } else {
      await ctx.db.write.insert(cronRuns).values({
        id: payload.runId,
        key: payload.key,
        origin: payload.origin,
        scheduledFor,
        jobId: job.id,
        attempt: job.attempt,
        startedAt,
        status: 'running',
        workerId: services.workerId,
      });
    }
    const topic =
      definition?.scope === 'platform' ? topics.platformCrons : topics.tenantCrons(ctx.tenant.id);
    const publish = (status: 'running' | 'succeeded' | 'failed', error: string | null = null) =>
      stores.bus.publish(topic, {
        type: 'cron',
        key: payload.key,
        runId: payload.runId,
        status,
        error,
        tenantId: ctx.tenant.id,
      });
    await publish('running');
    const finish = async (status: 'succeeded' | 'failed', error: string | null) => {
      const finishedAt = new Date();
      await ctx.db.write
        .update(cronRuns)
        .set({ status, finishedAt, error })
        .where(eq(cronRuns.id, payload.runId));
      if (definition?.scope === 'platform') {
        await data.system.write
          .update(cronSchedules)
          .set({ lastRunAt: finishedAt })
          .where(eq(cronSchedules.key, payload.key));
      } else {
        await upsert(
          data.system.write.insert(tenantCronState).values({
            tenantId: ctx.tenant.id,
            key: payload.key,
            lastRunAt: finishedAt,
            lastStatus: status,
          }),
          {
            target: [tenantCronState.tenantId, tenantCronState.key],
            set: { lastRunAt: finishedAt, lastStatus: status },
          },
        );
      }
      const durationMs = finishedAt.getTime() - startedAt.getTime();
      perf.record('job.slow', {
        durationMs,
        name: CRON_JOB,
        cron: payload.key,
        tenantId: ctx.tenant.id,
      });
      recordJob({ name: `cron:${payload.key}`, status, durationMs });
      recordJobSpan({
        name: `cron:${payload.key}`,
        status,
        durationMs,
        tenantId: ctx.tenant.id,
        requestId: ctx.requestId,
      });
      log.info({ status, durationMs, attempt: job.attempt }, 'cron run finished');
      await publish(status, error);
    };
    if (!definition) {
      await finish('failed', `cron "${payload.key}" is not registered`);
      return;
    }
    try {
      await definition.handler(ctx, {
        key: payload.key,
        scheduledFor,
        origin: payload.origin,
        signal: job.signal,
        services,
      });
    } catch (err) {
      log.error({ err }, 'cron run failed');
      await finish('failed', errorMessage(err));
      throw err;
    }
    await finish('succeeded', null);
  };

  const runTask = async (ctx: RequestContext, job: QueuedJob): Promise<void> => {
    const { taskId } = job.payload as TaskJobPayload;
    const [row] = await ctx.db.write.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
    if (!row) {
      ctx.log.warn({ taskId }, 'task job dropped: row missing');
      return;
    }
    // Idempotent: a redelivery of a finished or cancelled task is a no-op.
    if (row.status === 'cancelled' || row.status === 'succeeded') return;
    const definition = registry.task(row.taskKey);
    const log = ctx.log.child({ taskId, taskKey: row.taskKey });
    const topic = topics.tenantTasks(ctx.tenant.id);
    const publish = (event: Record<string, unknown>) =>
      stores.bus.publish(topic, { type: 'task', taskId, taskKey: row.taskKey, ...event });
    const startedAt = new Date();
    await ctx.db.write
      .update(tasks)
      .set({ status: 'running', startedAt, attempts: row.attempts + 1, jobId: job.id, error: null })
      .where(eq(tasks.id, taskId));
    await publish({ status: 'running' });

    const controller = new AbortController();
    const onAbort = () => controller.abort();
    job.signal.addEventListener('abort', onAbort, { once: true });
    const unsubscribe = stores.bus.subscribe(topic, (payload) => {
      const message = payload as { type?: string; taskId?: string };
      if (message.type === 'cancel' && message.taskId === taskId) controller.abort();
    });

    const finish = async (
      status: 'succeeded' | 'failed' | 'cancelled',
      patch: { result?: unknown; error?: string | null },
    ) => {
      const finishedAt = new Date();
      await ctx.db.write
        .update(tasks)
        .set({
          status,
          finishedAt,
          ...(status === 'succeeded' ? { progress: 100, result: patch.result ?? null } : {}),
          error: patch.error ?? null,
        })
        .where(eq(tasks.id, taskId));
      if (row.scheduledTaskId) {
        await ctx.db.write
          .update(scheduledTasks)
          .set({ lastRunAt: finishedAt, lastStatus: status })
          .where(eq(scheduledTasks.id, row.scheduledTaskId));
      }
      const durationMs = finishedAt.getTime() - startedAt.getTime();
      perf.record('task.slow', {
        durationMs,
        taskKey: row.taskKey,
        taskId,
        tenantId: ctx.tenant.id,
      });
      recordJob({ name: `task:${row.taskKey}`, status, durationMs });
      recordJobSpan({
        name: `task:${row.taskKey}`,
        status,
        durationMs,
        tenantId: ctx.tenant.id,
        requestId: ctx.requestId,
      });
      log.info({ status, durationMs, attempt: job.attempt }, 'task finished');
      await publish({ status, error: patch.error ?? null });
    };

    try {
      if (!definition) {
        await finish('failed', { error: `task type "${row.taskKey}" is not registered` });
        return;
      }
      const task: TaskContext = {
        id: taskId,
        log,
        signal: controller.signal,
        services,
        async progress(pct, message) {
          const progress = Math.max(0, Math.min(100, Math.round(pct)));
          await ctx.db.write
            .update(tasks)
            .set({ progress, progressMessage: message?.slice(0, 500) ?? null })
            .where(eq(tasks.id, taskId));
          await publish({ status: 'running', progress, message: message ?? null });
        },
        async storeResult(body, options) {
          const content = Buffer.isBuffer(body) ? body : await readAll(body);
          const sha256 = createHash('sha256').update(content).digest('hex');
          const id = newId();
          const originalName = sanitizeName(options.filename).slice(0, 255);
          const relative = `tasks/${taskId}/${id}/${originalName}`;
          await ctx.db.transaction(async (tx) => {
            await insertFile(tx, {
              id,
              storageDriver: ctx.storage.kind,
              storageKey: ctx.storage.keyFor(relative),
              originalName,
              mime: options.mimeType,
              size: content.length,
              sha256,
              visibility: 'private',
              ownerId: row.requestedBy,
            });
            await tx.update(tasks).set({ resultFileId: id }).where(eq(tasks.id, taskId));
          });
          await ctx.storage.put(relative, Readable.from(content), {
            contentType: options.mimeType,
            size: content.length,
          });
          return id;
        },
      };
      let result: unknown;
      try {
        result = await definition.run(ctx, row.params, task);
      } catch (err) {
        if (controller.signal.aborted) {
          await finish('cancelled', { error: null });
          return;
        }
        log.error({ err }, 'task failed');
        await finish('failed', { error: errorMessage(err) });
        // Tasks with side effects never retry (spec §12.6); the row is the record either way.
        if (!definition.sideEffects && job.attempt < job.maxAttempts) throw err;
        return;
      }
      if (controller.signal.aborted) {
        await finish('cancelled', { error: null });
        return;
      }
      await finish('succeeded', { result: result ?? null });
    } finally {
      unsubscribe();
      job.signal.removeEventListener('abort', onAbort);
    }
  };

  const dispatch: JobRuntime['dispatch'] = async (job) => {
    const tenant = await tenantOf(job);
    if (!tenant) return;
    await fair(job.queue, tenant.id, async () => {
      const ctx = await contextFor(tenant, {
        requestId: job.requestId,
        actor: job.actor,
        jobId: job.id,
        jobName: job.name,
      });
      if (job.name === CRON_JOB) return runCron(ctx, job);
      if (job.name === TASK_JOB) return runTask(ctx, job);
      const definition = registry.job(job.name);
      if (!definition) {
        ctx.log.error({ name: job.name }, 'job dropped: no handler registered');
        return;
      }
      const startedAt = Date.now();
      let status: 'succeeded' | 'failed' = 'succeeded';
      try {
        await definition.handler(ctx, job.payload, { ...job, services, contextFor });
      } catch (err) {
        status = 'failed';
        throw err;
      } finally {
        const durationMs = Date.now() - startedAt;
        perf.record('job.slow', {
          durationMs,
          name: job.name,
          queue: job.queue,
          tenantId: tenant.id,
        });
        recordJob({ name: `job:${job.name}`, status, durationMs });
        recordJobSpan({
          name: `job:${job.name}`,
          status,
          durationMs,
          tenantId: tenant.id,
          requestId: ctx.requestId,
        });
      }
    });
  };

  const track = async (job: QueuedJob): Promise<void> => {
    if (stopping) throw new Error('runtime is stopping');
    const promise = dispatch(job);
    running.add(promise);
    try {
      await promise;
    } finally {
      running.delete(promise);
    }
  };

  return {
    services,
    contextFor,
    dispatch,
    async start() {
      stopping = false;
      for (const queue of QUEUES) await stores.queue.work(queue, track);
    },
    async stop(graceMs = 30_000) {
      stopping = true;
      await stores.queue.stop();
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, graceMs);
        timer.unref();
      });
      await Promise.race([Promise.allSettled([...running]), timeout]);
      if (timer) clearTimeout(timer);
      if (running.size > 0) {
        services.log.warn({ running: running.size }, 'jobs still running at shutdown');
      }
    },
  };
}

export function workerIdOf(hostname: string, pid: number): string {
  return `${hostname}:${pid}`;
}

export interface AttachOptions {
  app: {
    apiConfig: { config: MjolnirConfig };
    data: DataLayer | null;
    mailers: MailerFactory;
    storage: StorageDriver;
    registry: JobsRegistry;
    loggers: { logger: Logger };
    addHook(name: 'onClose', hook: () => Promise<void>): unknown;
  };
  stores: Stores;
  workerId: string;
}

/**
 * Runs the job runtime inside the API process (the `single` topology and the test harness).
 * Without a data layer there is nothing to run; the queue keeps jobs until a worker attaches.
 */
export async function attachJobRuntime(options: AttachOptions): Promise<JobRuntime | null> {
  const { app, stores, workerId } = options;
  if (!app.data) return null;
  const runtime = createJobRuntime({
    config: app.apiConfig.config,
    data: app.data,
    stores,
    mailers: app.mailers,
    storage: app.storage,
    registry: app.registry,
    log: app.loggers.logger,
    workerId,
  });
  await runtime.start();
  app.addHook('onClose', async () => {
    await runtime.stop(5_000);
  });
  return runtime;
}
