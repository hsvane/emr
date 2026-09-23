/**
 * `JobQueue` on BullMQ (spec §12.1): the `redis` backend. One BullMQ queue per name of
 * `QUEUES` under `<prefix>:jobs`; retries are exponential from `RETRY_DELAY_SECONDS`,
 * failed jobs that exhausted their attempts are the dead letters and stay in Redis until a
 * platform admin retries or discards them (spec §12.5).
 */
import { Queue, Worker, type Job } from 'bullmq';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';

import {
  DEFAULT_MAX_ATTEMPTS,
  JOB_EXPIRE_SECONDS,
  QUEUES,
  RETRY_DELAY_SECONDS,
  errorMessage,
  jobId,
  parseJobId,
  type DeadLetter,
  type JobEnvelope,
  type JobHandler,
  type JobQueue,
  type QueueName,
  type QueueStats,
} from './job-queue.js';

export interface BullmqJobQueueOptions {
  redis: Redis;
  prefix: string;
  log: Logger;
}

interface PendingWorker {
  handler: JobHandler;
  concurrency: number;
}

const COMPLETED_RETENTION_SECONDS = 24 * 3600;

export function createBullmqJobQueue(options: BullmqJobQueueOptions): JobQueue {
  const { log } = options;
  const prefix = `${options.prefix}:jobs`;
  const connection = options.redis;
  // BullMQ's Worker issues blocking commands and refuses a connection configured with
  // `maxRetriesPerRequest` set (ours is 3, spec §12.1's shared client) — it requires `null` so a
  // blocked call is never abandoned mid-block. `Queue` has no such requirement, so only workers
  // get a dedicated duplicate; sharing `connection` as-is for both, the natural first attempt,
  // fails every worker at construction time (`BullMQ: Your redis options maxRetriesPerRequest
  // must be null`), which the test suite's `MemoryJobQueue` backend can never exercise.
  const workerConnection = connection.duplicate({ maxRetriesPerRequest: null });
  workerConnection.on('error', (error) =>
    log.error({ err: error }, 'bullmq worker connection error'),
  );
  const queues = new Map<QueueName, Queue<JobEnvelope>>();
  const workers = new Map<QueueName, Worker<JobEnvelope>>();
  const pendingWorkers = new Map<QueueName, PendingWorker>();
  const controllers = new Set<AbortController>();
  let started = false;

  const queueFor = (name: QueueName): Queue<JobEnvelope> => {
    let queue = queues.get(name);
    if (!queue) {
      queue = new Queue<JobEnvelope>(name, { connection, prefix });
      queues.set(name, queue);
    }
    return queue;
  };

  const attach = (name: QueueName, pending: PendingWorker): void => {
    const worker = new Worker<JobEnvelope>(
      name,
      async (job: Job<JobEnvelope>) => {
        const controller = new AbortController();
        controllers.add(controller);
        try {
          await pending.handler({
            ...job.data,
            id: jobId(name, String(job.id)),
            queue: name,
            attempt: job.attemptsMade + 1,
            maxAttempts: job.opts.attempts ?? DEFAULT_MAX_ATTEMPTS[name],
            signal: controller.signal,
          });
        } finally {
          controllers.delete(controller);
        }
      },
      {
        connection: workerConnection,
        prefix,
        concurrency: pending.concurrency,
        lockDuration: JOB_EXPIRE_SECONDS * 1000,
      },
    );
    worker.on('error', (error) => log.error({ err: error, queue: name }, 'bullmq worker error'));
    worker.on('failed', (job, error) =>
      log.warn({ err: error, jobId: job?.id, queue: name }, 'job attempt failed'),
    );
    workers.set(name, worker);
  };

  const toDeadLetter = (name: QueueName, job: Job<JobEnvelope>): DeadLetter => ({
    id: jobId(name, String(job.id)),
    queue: name,
    name: job.data.name,
    tenantId: job.data.tenantId,
    payload: job.data.payload,
    ...(job.data.requestId ? { requestId: job.data.requestId } : {}),
    ...(job.data.actor ? { actor: job.data.actor } : {}),
    attempts: job.attemptsMade,
    maxAttempts: job.opts.attempts ?? DEFAULT_MAX_ATTEMPTS[name],
    error: job.failedReason ? job.failedReason : null,
    createdAt: new Date(job.timestamp),
    failedAt: job.finishedOn ? new Date(job.finishedOn) : null,
  });

  return {
    backend: 'bullmq',
    async start() {
      if (started) return;
      started = true;
      for (const name of QUEUES) queueFor(name);
      for (const [name, pending] of pendingWorkers) attach(name, pending);
    },
    async enqueue(name, job, opts = {}) {
      const maxAttempts = opts.maxAttempts ?? DEFAULT_MAX_ATTEMPTS[name];
      const delay = opts.runAt ? Math.max(0, opts.runAt.getTime() - Date.now()) : 0;
      const added = await queueFor(name).add(job.name, job, {
        attempts: Math.max(1, maxAttempts),
        backoff: { type: 'exponential', delay: RETRY_DELAY_SECONDS * 1000 },
        ...(delay > 0 ? { delay } : {}),
        ...(opts.singletonKey ? { jobId: `s-${opts.singletonKey.replace(/[^\w.-]/g, '_')}` } : {}),
        removeOnComplete: { age: COMPLETED_RETENTION_SECONDS },
        removeOnFail: false,
      });
      return jobId(name, String(added.id));
    },
    async work(name, handler, opts = {}) {
      const pending = { handler, concurrency: opts.concurrency ?? 1 };
      pendingWorkers.set(name, pending);
      if (started) attach(name, pending);
    },
    async cancel(id) {
      const parsed = parseJobId(id);
      if (!parsed) return false;
      const job = await queueFor(parsed.queue).getJob(parsed.backendId);
      if (!job) return false;
      const state = await job.getState();
      if (state !== 'waiting' && state !== 'delayed' && state !== 'prioritized') return false;
      try {
        await job.remove();
        return true;
      } catch (error) {
        log.warn({ err: error, jobId: id }, errorMessage(error));
        return false;
      }
    },
    async stats() {
      const result: QueueStats[] = [];
      for (const name of QUEUES) {
        const counts = await queueFor(name).getJobCounts(
          'wait',
          'active',
          'failed',
          'delayed',
          'prioritized',
        );
        result.push({
          queue: name,
          queued: (counts.wait ?? 0) + (counts.prioritized ?? 0),
          active: counts.active ?? 0,
          failed: counts.failed ?? 0,
          scheduled: counts.delayed ?? 0,
        });
      }
      return result;
    },
    async deadLetters(query = {}) {
      const letters: DeadLetter[] = [];
      for (const name of QUEUES) {
        const failed = await queueFor(name).getFailed(0, 999);
        for (const job of failed) {
          const attempts = job.opts.attempts ?? DEFAULT_MAX_ATTEMPTS[name];
          if (job.attemptsMade < attempts) continue;
          if (query.tenantId && job.data.tenantId !== query.tenantId) continue;
          letters.push(toDeadLetter(name, job));
        }
      }
      letters.sort((a, b) => (b.failedAt?.getTime() ?? 0) - (a.failedAt?.getTime() ?? 0));
      return letters.slice(0, query.limit ?? 100);
    },
    async retry(id) {
      const parsed = parseJobId(id);
      if (!parsed) return false;
      const job = await queueFor(parsed.queue).getJob(parsed.backendId);
      if (!job || (await job.getState()) !== 'failed') return false;
      await job.retry('failed');
      return true;
    },
    async discard(id) {
      const parsed = parseJobId(id);
      if (!parsed) return false;
      const job = await queueFor(parsed.queue).getJob(parsed.backendId);
      if (!job || (await job.getState()) !== 'failed') return false;
      await job.remove();
      return true;
    },
    async stop() {
      for (const controller of controllers) controller.abort();
      await Promise.all([...workers.values()].map((worker) => worker.close()));
      workers.clear();
    },
    async close() {
      await Promise.all([...workers.values()].map((worker) => worker.close()));
      workers.clear();
      await Promise.all([...queues.values()].map((queue) => queue.close()));
      queues.clear();
      workerConnection.disconnect();
      started = false;
    },
  };
}
