/**
 * `JobQueue` on pg-boss (spec §12.1): the `sql` backend, queues live in the `pgboss` schema of
 * the system database. Each queue of `QUEUES` is created at `start()` with the retry policy of
 * spec §12.5 and `dead` as its dead-letter queue; retries are exponential from
 * `RETRY_DELAY_SECONDS` and jobs whose lease exceeds `JOB_EXPIRE_SECONDS` are retried.
 */
import { PgBoss, type JobWithMetadata } from 'pg-boss';
import type { Logger } from 'pino';

import {
  DEFAULT_MAX_ATTEMPTS,
  JOB_EXPIRE_SECONDS,
  QUEUES,
  RETRY_DELAY_SECONDS,
  jobId,
  parseJobId,
  type DeadLetter,
  type JobEnvelope,
  type JobHandler,
  type JobQueue,
  type QueueName,
  type QueueStats,
} from './job-queue.js';

export const PG_BOSS_SCHEMA = 'pgboss';
export const DEAD_QUEUE = 'dead';

export interface PgBossJobQueueOptions {
  url: string;
  ssl: boolean;
  service: string;
  log: Logger;
  /** Connections of the pg-boss pool (default 5). */
  max?: number;
}

// pg-boss ids are UUIDs; anything else is rejected before it reaches a query.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseBackendId(id: string): { queue: QueueName; backendId: string } | null {
  const parsed = parseJobId(id);
  return parsed && UUID.test(parsed.backendId) ? parsed : null;
}

interface PendingWorker {
  handler: JobHandler;
  concurrency: number;
}

export function createPgBossJobQueue(options: PgBossJobQueueOptions): JobQueue {
  const { log } = options;
  const boss = new PgBoss({
    connectionString: options.url,
    schema: PG_BOSS_SCHEMA,
    max: options.max ?? 5,
    application_name: `mjolnir-${options.service}-jobs`,
    ...(options.ssl ? { ssl: { rejectUnauthorized: true } } : {}),
  });
  boss.on('error', (error: Error) => log.error({ err: error }, 'pg-boss error'));
  const workers = new Map<QueueName, PendingWorker>();
  let started = false;

  const attach = async (queue: QueueName, worker: PendingWorker): Promise<void> => {
    await boss.work<JobEnvelope>(
      queue,
      {
        batchSize: 1,
        localConcurrency: worker.concurrency,
        pollingIntervalSeconds: 2,
        includeMetadata: true,
      },
      async (jobs) => {
        for (const job of jobs) {
          const meta = job as JobWithMetadata<JobEnvelope>;
          await worker.handler({
            ...job.data,
            id: jobId(queue, job.id),
            queue,
            attempt: meta.retryCount + 1,
            maxAttempts: meta.retryLimit + 1,
            signal: job.signal,
          });
        }
      },
    );
  };

  const toDeadLetter = async (job: JobWithMetadata<JobEnvelope>): Promise<DeadLetter | null> => {
    const queue = job.sourceName;
    const parsed = queue ? parseJobId(`${queue}:x`) : null;
    if (!parsed || !queue) return null;
    let error: string | null = null;
    const output = job.output as { message?: string } | null | undefined;
    if (output && typeof output.message === 'string') error = output.message;
    if (error === null && job.sourceId) {
      const source = await boss.getJobById<JobEnvelope>(queue, job.sourceId);
      const sourceOutput = source?.output as { message?: string } | null | undefined;
      if (sourceOutput && typeof sourceOutput.message === 'string') error = sourceOutput.message;
    }
    const data = job.data;
    return {
      id: jobId(parsed.queue, job.id),
      queue: parsed.queue,
      name: data.name,
      tenantId: data.tenantId,
      payload: data.payload,
      ...(data.requestId ? { requestId: data.requestId } : {}),
      ...(data.actor ? { actor: data.actor } : {}),
      attempts: (job.sourceRetryCount ?? 0) + 1,
      maxAttempts: DEFAULT_MAX_ATTEMPTS[parsed.queue],
      error,
      createdAt: job.sourceCreatedOn ?? job.createdOn,
      failedAt: job.createdOn,
    };
  };

  return {
    backend: 'pg-boss',
    async start() {
      if (started) return;
      await boss.start();
      // The dead-letter queue must exist before the queues that point at it.
      await boss.createQueue(DEAD_QUEUE, { retryLimit: 0, retentionSeconds: 30 * 24 * 3600 });
      for (const queue of QUEUES) {
        await boss.createQueue(queue, {
          retryLimit: DEFAULT_MAX_ATTEMPTS[queue] - 1,
          retryDelay: RETRY_DELAY_SECONDS,
          retryBackoff: true,
          deadLetter: DEAD_QUEUE,
          expireInSeconds: JOB_EXPIRE_SECONDS,
        });
      }
      started = true;
      for (const [queue, worker] of workers) await attach(queue, worker);
    },
    async enqueue(queue, job, opts = {}) {
      const maxAttempts = opts.maxAttempts ?? DEFAULT_MAX_ATTEMPTS[queue];
      if (opts.singletonKey) {
        // Queues use the `standard` policy (the `short`/`stately` policies would also collapse
        // keyless jobs), so the "one queued job per key" rule is applied here: the scheduler
        // lock makes the check-then-send race harmless for the crons that rely on it.
        const [existing] = await boss.findJobs<JobEnvelope>(queue, {
          key: opts.singletonKey,
          queued: true,
        });
        if (existing) return jobId(queue, existing.id);
      }
      const id = await boss.send(queue, job, {
        retryLimit: Math.max(0, maxAttempts - 1),
        ...(opts.runAt ? { startAfter: opts.runAt } : {}),
        ...(opts.singletonKey ? { singletonKey: opts.singletonKey } : {}),
      });
      return jobId(queue, id ?? 'singleton');
    },
    async work(queue, handler, opts = {}) {
      const worker = { handler, concurrency: opts.concurrency ?? 1 };
      workers.set(queue, worker);
      if (started) await attach(queue, worker);
    },
    async cancel(id) {
      const parsed = parseBackendId(id);
      if (!parsed) return false;
      const job = await boss.getJobById(parsed.queue, parsed.backendId);
      if (!job || (job.state !== 'created' && job.state !== 'retry')) return false;
      await boss.cancel(parsed.queue, parsed.backendId);
      return true;
    },
    async stats() {
      // Counts are the ones pg-boss's monitor caches on the queue rows (refreshed about every
      // minute); the panel's Queues tab is a coarse view and does not need them live.
      const queues = await boss.getQueues([...QUEUES]);
      const byName = new Map(queues.map((q) => [q.name, q]));
      return QUEUES.map<QueueStats>((queue) => {
        const q = byName.get(queue);
        return {
          queue,
          queued: q?.queuedCount ?? 0,
          active: q?.activeCount ?? 0,
          failed: q?.failedCount ?? 0,
          scheduled: q?.deferredCount ?? 0,
        };
      });
    },
    async deadLetters(query = {}) {
      const jobs = await boss.findJobs<JobEnvelope>(DEAD_QUEUE, {
        ...(query.tenantId ? { data: { tenantId: query.tenantId } } : {}),
        queued: true,
      });
      const letters: DeadLetter[] = [];
      for (const job of jobs) {
        const letter = await toDeadLetter(job as JobWithMetadata<JobEnvelope>);
        if (letter) letters.push(letter);
      }
      letters.sort((a, b) => (b.failedAt?.getTime() ?? 0) - (a.failedAt?.getTime() ?? 0));
      return letters.slice(0, query.limit ?? 100);
    },
    async retry(id) {
      const parsed = parseBackendId(id);
      if (!parsed) return false;
      const job = await boss.getJobById<JobEnvelope>(DEAD_QUEUE, parsed.backendId);
      if (!job) return false;
      await boss.send(parsed.queue, job.data, {
        retryLimit: DEFAULT_MAX_ATTEMPTS[parsed.queue] - 1,
      });
      await boss.deleteJob(DEAD_QUEUE, parsed.backendId);
      return true;
    },
    async discard(id) {
      const parsed = parseBackendId(id);
      if (!parsed) return false;
      const job = await boss.getJobById(DEAD_QUEUE, parsed.backendId);
      if (!job) return false;
      await boss.deleteJob(DEAD_QUEUE, parsed.backendId);
      return true;
    },
    async stop() {
      if (!started) return;
      await boss.stop({ graceful: true, timeout: 30_000, close: false });
      started = false;
    },
    async close() {
      if (started) {
        await boss.stop({ graceful: true, timeout: 30_000, close: true });
        started = false;
      }
    },
  };
}
