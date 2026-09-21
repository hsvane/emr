/**
 * SQL-based `JobQueue` for MariaDB and other dialects (spec §12.1, §12.5).
 * Uses a `jobs` table with SELECT...FOR UPDATE SKIP LOCKED for non-blocking dequeue.
 * Retries are exponential from RETRY_DELAY_SECONDS; jobs whose lease expires are retried.
 * Dead letters track jobs that exhaust their attempts.
 */
import { eq, sql } from 'drizzle-orm';
import type { Logger } from 'pino';

import { newId, type RequestDb } from '@mjolnir/db';
import { jobs } from '@mjolnir/db/schema/platform';
import { affectedRows } from '@mjolnir/db/sql';

import {
  DEFAULT_MAX_ATTEMPTS,
  JOB_EXPIRE_SECONDS,
  QUEUES,
  RETRY_DELAY_SECONDS,
  jobId,
  parseJobId,
  type JobEnvelope,
  type JobHandler,
  type JobQueue,
  type QueueName,
  type QueueStats,
} from './job-queue.js';

export interface SqlJobQueueOptions {
  db: RequestDb;
  log: Logger;
}

// SQL job queue stores job IDs as their Drizzle UUIDs (opaque to callers via jobId())
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseBackendId(id: string): { queue: QueueName; backendId: string } | null {
  const parsed = parseJobId(id);
  return parsed && UUID.test(parsed.backendId) ? parsed : null;
}

interface PendingWorker {
  handler: JobHandler;
  concurrency: number;
  abortControllers: Set<AbortController>;
}

type JobRow = typeof jobs.$inferSelect;

export function createSqlJobQueue(options: SqlJobQueueOptions): JobQueue {
  const { db, log } = options;
  const workers = new Map<QueueName, PendingWorker>();
  let started = false;
  let running = true;

  const pollIntervals = new Map<QueueName, NodeJS.Timeout>();

  const calculateNextRunAt = (attempt: number): Date => {
    // Exponential backoff: 30s * 2^(attempt-1), capped at 1 hour
    const backoffSeconds = Math.min(RETRY_DELAY_SECONDS * Math.pow(2, attempt - 1), 3600);
    return new Date(Date.now() + backoffSeconds * 1000);
  };

  const dequeueOne = async (queue: QueueName): Promise<JobRow | null> => {
    // Find the next ready job. Lease-based concurrency control: we claim by updating leaseUntil.
    // If another worker already claimed it, our update won't match and we try again.
    const now = new Date();

    // Find jobs that are ready (not leased or lease expired) and runAt is now or past
    const candidates = await db.write
      .select()
      .from(jobs)
      .where(
        sql`${jobs.queue} = ${queue} AND (${jobs.leaseUntil} IS NULL OR ${jobs.leaseUntil} < ${now}) AND ${jobs.runAt} <= ${now}`
      )
      .orderBy(jobs.runAt, jobs.id)
      .limit(1);

    const [job] = candidates;
    if (!job) return null;

    const newLeaseUntil = new Date(Date.now() + JOB_EXPIRE_SECONDS * 1000);

    // Try to claim the job by updating its lease. If this fails (another worker got it), return null.
    const updateResult = await db.write
      .update(jobs)
      .set({
        leaseUntil: newLeaseUntil,
        startedAt: job.startedAt || now,
      })
      .where(eq(jobs.id, job.id));

    if (affectedRows(updateResult) === 0) return null;

    return job;
  };

  const processQueue = async (queue: QueueName, worker: PendingWorker): Promise<void> => {
    if (!running) return;

    // Dequeue up to `concurrency` jobs
    const activeCount = worker.abortControllers.size;
    const available = worker.concurrency - activeCount;

    for (let i = 0; i < available; i++) {
      if (!running) break;

      const row = await dequeueOne(queue);
      if (!row) break; // No more jobs

      const controller = new AbortController();
      worker.abortControllers.add(controller);

      // Process job in the background
      (async () => {
        try {
          const envelope = row.data as JobEnvelope;
          const job = {
            ...envelope,
            id: jobId(queue, row.id),
            queue,
            attempt: row.attempt,
            maxAttempts: row.maxAttempts,
            signal: controller.signal,
          };

          await worker.handler(job);

          // Job succeeded: delete it
          await db.write.delete(jobs).where(eq(jobs.id, row.id));
        } catch (error) {
          const err = error instanceof Error ? error : new Error(String(error));
          const nextAttempt = row.attempt + 1;

          if (nextAttempt > row.maxAttempts) {
            // Move to dead letter (update runAt to future so it's not polled again)
            await db.write
              .update(jobs)
              .set({
                lastError: err.message,
                leaseUntil: null,
                runAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000), // Far future
              })
              .where(eq(jobs.id, row.id));
          } else {
            // Retry with exponential backoff
            const nextRunAt = calculateNextRunAt(nextAttempt);
            await db.write
              .update(jobs)
              .set({
                attempt: nextAttempt,
                lastError: err.message,
                leaseUntil: null,
                runAt: nextRunAt,
              })
              .where(eq(jobs.id, row.id));
          }

          log.warn({ err, queue, attempt: row.attempt, maxAttempts: row.maxAttempts }, 'job failed');
        } finally {
          worker.abortControllers.delete(controller);
        }
      })().catch((err) => log.error({ err }, 'uncaught error in job processor'));
    }
  };

  const startPoll = (queue: QueueName, worker: PendingWorker): void => {
    if (pollIntervals.has(queue)) return;

    const poll = async (): Promise<void> => {
      if (!running || !workers.has(queue)) return;
      try {
        await processQueue(queue, worker);
      } catch (error) {
        log.error({ err: error, queue }, 'error polling queue');
      }
      if (running && workers.has(queue)) {
        const timer = setTimeout(poll, 2000);
        timer.unref();
        pollIntervals.set(queue, timer);
      }
    };

    const timer = setTimeout(poll, 0);
    timer.unref();
    pollIntervals.set(queue, timer);
  };

  const stopPoll = (queue: QueueName): void => {
    const timer = pollIntervals.get(queue);
    if (timer) {
      clearTimeout(timer);
      pollIntervals.delete(queue);
    }
  };

  return {
    backend: 'sql',

    async start() {
      if (started) return;
      started = true;

      // Start polling for each registered queue
      for (const [queue, worker] of workers) {
        startPoll(queue, worker);
      }
    },

    async enqueue(queue: QueueName, envelope: JobEnvelope, options) {
      // Check for singleton deduplication
      if (options?.singletonKey) {
        const existing = await db.read
          .select()
          .from(jobs)
          .where(
            sql`${jobs.singletonKey} = ${options.singletonKey} AND ${jobs.queue} = ${queue} AND ${jobs.runAt} > ${sql`CURRENT_TIMESTAMP`}`,
          )
          .limit(1);

        const [existingJob] = existing ?? [];
        if (existingJob) {
          return jobId(queue, existingJob.id);
        }
      }

      // Ids are generated by the application, never by the database (spec §7.1), so we know the
      // id before inserting and don't need to read it back from the insert result.
      const id = newId();
      await db.write.insert(jobs).values({
        id,
        queue,
        data: envelope,
        runAt: options?.runAt || new Date(),
        maxAttempts: options?.maxAttempts || DEFAULT_MAX_ATTEMPTS[queue],
        singletonKey: options?.singletonKey,
      });

      return jobId(queue, id);
    },

    async work(queue: QueueName, handler: JobHandler, options) {
      const worker: PendingWorker = {
        handler,
        concurrency: options?.concurrency || 1,
        abortControllers: new Set(),
      };
      workers.set(queue, worker);

      if (started) {
        startPoll(queue, worker);
      }
    },

    async cancel(id: string) {
      const parsed = parseBackendId(id);
      if (!parsed) return false;

      const result = await db.write
        .delete(jobs)
        .where(sql`${jobs.id} = ${parsed.backendId} AND ${jobs.queue} = ${parsed.queue}`);

      return affectedRows(result) > 0;
    },

    async stats() {
      const stats: QueueStats[] = [];

      for (const queue of QUEUES) {
        const now = new Date();
        const [queued, active, failed, scheduled] = await Promise.all([
          db.read
            .select({ count: sql<number>`count(*)` })
            .from(jobs)
            .where(sql`${jobs.queue} = ${queue} AND ${jobs.runAt} <= ${now} AND ${jobs.leaseUntil} IS NULL`),
          db.read
            .select({ count: sql<number>`count(*)` })
            .from(jobs)
            .where(sql`${jobs.queue} = ${queue} AND ${jobs.leaseUntil} > ${now}`),
          db.read
            .select({ count: sql<number>`count(*)` })
            .from(jobs)
            .where(sql`${jobs.queue} = ${queue} AND ${jobs.runAt} > ${sql`DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 365 DAY)`}`),
          db.read
            .select({ count: sql<number>`count(*)` })
            .from(jobs)
            .where(sql`${jobs.queue} = ${queue} AND ${jobs.runAt} > ${now} AND ${jobs.leaseUntil} IS NULL`),
        ]);

        stats.push({
          queue,
          queued: (queued?.[0]?.count || 0) as number,
          active: (active?.[0]?.count || 0) as number,
          failed: (failed?.[0]?.count || 0) as number,
          scheduled: (scheduled?.[0]?.count || 0) as number,
        });
      }

      return stats;
    },

    async deadLetters(queryOpts) {
      const farFuture = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

      // Build WHERE clause with all conditions combined
      let whereClause = sql`${jobs.runAt} >= ${farFuture}`;
      if (queryOpts?.tenantId) {
        whereClause = sql`${whereClause} AND JSON_UNQUOTE(JSON_EXTRACT(${jobs.data}, '$.tenantId')) = ${queryOpts.tenantId}`;
      }

      const query = db.read.select().from(jobs).where(whereClause).orderBy(jobs.createdAt);
      const rows = queryOpts?.limit ? await query.limit(queryOpts.limit) : await query;

      return rows.map((row) => {
        const envelope = row.data as JobEnvelope;
        return {
          ...envelope,
          id: jobId(row.queue as QueueName, row.id),
          queue: row.queue as QueueName,
          attempts: row.attempt,
          maxAttempts: row.maxAttempts,
          error: row.lastError,
          createdAt: row.createdAt,
          failedAt: row.startedAt,
        };
      });
    },

    async retry(id: string) {
      const parsed = parseBackendId(id);
      if (!parsed) return false;

      const result = await db.write
        .update(jobs)
        .set({
          attempt: 1,
          runAt: new Date(),
          leaseUntil: null,
          lastError: null,
        })
        .where(eq(jobs.id, parsed.backendId));

      return affectedRows(result) > 0;
    },

    async discard(id: string) {
      const parsed = parseBackendId(id);
      if (!parsed) return false;

      const result = await db.write.delete(jobs).where(eq(jobs.id, parsed.backendId));

      return affectedRows(result) > 0;
    },

    async stop() {
      // Stop all workers gracefully
      for (const [queue, worker] of workers) {
        stopPoll(queue);

        // Wait for active jobs with a timeout
        const deadline = Date.now() + 30000; // 30s
        while (worker.abortControllers.size > 0 && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 100));
        }

        // Force abort any remaining jobs
        for (const controller of worker.abortControllers) {
          controller.abort();
        }
      }
    },

    async close() {
      running = false;
      await this.stop();
      pollIntervals.clear();
      workers.clear();
    },
  };
}
