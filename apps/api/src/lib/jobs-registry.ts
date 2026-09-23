/**
 * Job, cron and task definitions (spec §12.5, §12.6). Modules declare them in their `jobs.ts`
 * with `defineJob`, `defineCron` and `defineTask`; `createRegistry` collects every module and
 * refuses duplicates. The runtime (`jobs/runtime.ts`) dispatches queued jobs by name, the
 * scheduler enqueues `cron.run` jobs for the crons and `tasks.run` for tasks.
 */
import type { TSchema } from '@sinclair/typebox';
import type { Logger } from 'pino';

import type { TenantRecord } from '@mjolnir/db';
import type { Permission, QueueName } from '@mjolnir/schemas';

import type { Principal, RequestContext } from './context.js';
import type { ContextOptions, JobServices } from '../jobs/runtime.js';
import type {
  EnqueueOptions,
  JobActor,
  JobEnvelope,
  JobQueue,
  QueuedJob,
} from '../stores/job-queue.js';

export type JobPayload = Record<string, unknown>;

/** The queued job plus the process services a handler may need beyond `ctx` (mailers, stores, data layer). */
export interface JobRunInfo extends QueuedJob {
  services: JobServices;
  /** A context for another tenant (platform jobs that act on a tenant, e.g. provisioning). */
  contextFor(tenant: TenantRecord, options?: ContextOptions): Promise<RequestContext>;
}

export type JobHandlerFn<P extends JobPayload = JobPayload> = (
  ctx: RequestContext,
  payload: P,
  job: JobRunInfo,
) => Promise<void>;

export interface JobDefinition<P extends JobPayload = JobPayload> {
  name: string;
  queue: QueueName;
  /** Overrides the queue default (spec §12.5). */
  maxAttempts?: number;
  handler: JobHandlerFn<P>;
}

export interface CronRunInfo {
  key: string;
  /** The tick the run belongs to (UTC); manual runs use the request time. */
  scheduledFor: Date;
  origin: 'schedule' | 'manual';
  signal: AbortSignal;
  services: JobServices;
}

export type CronHandlerFn = (ctx: RequestContext, run: CronRunInfo) => Promise<void>;

export interface CronDefinition {
  key: string;
  scope: 'platform' | 'tenant';
  queue: QueueName;
  /** Five-field expression or `@hourly|@daily|@weekly|@monthly`. */
  schedule: string;
  /** Default `UTC`. */
  timezone?: string;
  /** Platform admins may change schedule and enabled flag. */
  configurable: boolean;
  /** Tenants may override the platform values. */
  tenantAdjustable: boolean;
  /** Floor for tenant overrides, on top of `jobs.tenant_min_interval_minutes`. */
  minIntervalMinutes?: number;
  /** English description for the OpenAPI document; the panel localizes `crons.<key>.description`. */
  description: string;
  handler: CronHandlerFn;
}

export interface TaskContext {
  /** Id of the `tasks` row this run belongs to; handlers that record elsewhere link to it. */
  id: string;
  /** Reports progress to the `tasks` row and the tenant's SSE stream. */
  progress(pct: number, message?: string): Promise<void>;
  log: Logger;
  /** Aborted on cancel or shutdown; long loops check it between steps. */
  signal: AbortSignal;
  /**
   * Stores the task output as a file owned by the requester (private) and links it to the task;
   * returns the file id.
   */
  storeResult(
    body: NodeJS.ReadableStream | Buffer,
    options: { filename: string; mimeType: string },
  ): Promise<string>;
  services: JobServices;
}

export type TaskRunFn<P = Record<string, unknown>> = (
  ctx: RequestContext,
  params: P,
  task: TaskContext,
) => Promise<unknown>;

export interface TaskDefinition<P = Record<string, unknown>> {
  key: string;
  queue: QueueName;
  paramsSchema: TSchema;
  /** Required to request and to read tasks of this type. */
  permission: Permission;
  schedulable: boolean;
  maxAttempts?: number;
  /** Tasks with side effects are never retried automatically. */
  sideEffects: boolean;
  /** Requires a recent MFA check (spec §9.5); enforced by `runTask()` against the triggering request's ctx. */
  requiresStepUp?: boolean;
  description: string;
  run: TaskRunFn<P>;
}

export interface JobsModule {
  jobs?: JobDefinition[];
  crons?: CronDefinition[];
  tasks?: TaskDefinition[];
}

export function defineJob<P extends JobPayload>(definition: JobDefinition<P>): JobDefinition {
  return definition as unknown as JobDefinition;
}

export function defineCron(definition: CronDefinition): CronDefinition {
  return definition;
}

export function defineTask<P = Record<string, unknown>>(
  definition: TaskDefinition<P>,
): TaskDefinition {
  return definition as unknown as TaskDefinition;
}

export interface JobsRegistry {
  jobs: ReadonlyMap<string, JobDefinition>;
  crons: ReadonlyMap<string, CronDefinition>;
  tasks: ReadonlyMap<string, TaskDefinition>;
  job(name: string): JobDefinition | undefined;
  cron(key: string): CronDefinition | undefined;
  task(key: string): TaskDefinition | undefined;
  cronsOf(scope: 'platform' | 'tenant'): CronDefinition[];
}

const KEY = /^[a-z][a-z0-9_.-]{1,62}$/;

export function createRegistry(modules: readonly JobsModule[]): JobsRegistry {
  const jobs = new Map<string, JobDefinition>();
  const crons = new Map<string, CronDefinition>();
  const tasks = new Map<string, TaskDefinition>();
  const add = <T>(map: Map<string, T>, kind: string, key: string, value: T) => {
    if (!KEY.test(key)) throw new Error(`${kind} "${key}" has an invalid key`);
    if (map.has(key)) throw new Error(`${kind} "${key}" is defined twice`);
    map.set(key, value);
  };
  for (const module of modules) {
    for (const job of module.jobs ?? []) add(jobs, 'job', job.name, job);
    for (const cron of module.crons ?? []) add(crons, 'cron', cron.key, cron);
    for (const task of module.tasks ?? []) add(tasks, 'task', task.key, task);
  }
  return {
    jobs,
    crons,
    tasks,
    job: (name) => jobs.get(name),
    cron: (key) => crons.get(key),
    task: (key) => tasks.get(key),
    cronsOf: (scope) => [...crons.values()].filter((cron) => cron.scope === scope),
  };
}

/** Names of the two jobs the runtime itself handles (spec §12.6). */
export const CRON_JOB = 'cron.run';
export const TASK_JOB = 'tasks.run';

export interface CronJobPayload extends JobPayload {
  key: string;
  scheduledFor: string;
  origin: 'schedule' | 'manual';
  runId: string;
}

export interface TaskJobPayload extends JobPayload {
  taskId: string;
}

/** What `ctx.jobs` exposes (spec §6.4): the queue with `tenantId`, `requestId` and actor pre-bound. */
export interface JobsHandle {
  enqueue(name: string, payload: JobPayload, options?: EnqueueOptions): Promise<string>;
}

export interface BindJobsOptions {
  queue: JobQueue;
  registry: JobsRegistry;
  tenantId: string;
  requestId?: string;
  /** Read lazily: the auth plugin replaces the principal after the ctx plugin ran. */
  actor: () => JobActor;
}

export function bindJobs(options: BindJobsOptions): JobsHandle {
  return {
    async enqueue(name, payload, enqueueOptions = {}) {
      const definition = options.registry.job(name);
      if (!definition) throw new Error(`unknown job "${name}"`);
      const envelope: JobEnvelope = {
        name,
        tenantId: options.tenantId,
        payload,
        actor: options.actor(),
        ...(options.requestId ? { requestId: options.requestId } : {}),
      };
      const withAttempts =
        definition.maxAttempts !== undefined && enqueueOptions.maxAttempts === undefined
          ? { ...enqueueOptions, maxAttempts: definition.maxAttempts }
          : enqueueOptions;
      return options.queue.enqueue(definition.queue, envelope, withAttempts);
    },
  };
}

export function jobActorOf(principal: Principal): JobActor {
  switch (principal.kind) {
    case 'user':
      return { actorType: 'user', actorId: principal.id };
    case 'api_key':
      return { actorType: 'api_key', actorId: principal.id };
    case 'impersonation':
      return { actorType: 'user', actorId: principal.platformUserId };
    case 'anonymous':
      return { actorType: 'system' };
  }
}
