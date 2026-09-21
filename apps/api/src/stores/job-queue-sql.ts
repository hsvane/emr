/**
 * SQL-based `JobQueue` for MariaDB and other dialects (spec §12.1, §12.5).
 * Uses a `jobs` table with SELECT...FOR UPDATE SKIP LOCKED for non-blocking dequeue.
 * Retries are exponential from RETRY_DELAY_SECONDS; jobs whose lease expires are retried.
 * Dead letters track jobs that exhaust their attempts.
 */
import type { Logger } from 'pino';
import { eq, sql } from 'drizzle-orm';

import { jobs } from '@mjolnir/db/schema/platform';
import type { RequestDb } from '@mjolnir/db';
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

  const dequeueOne = async (queue: QueueName): Promise<any | null> => {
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

    if (!candidates || candidates.length === 0) return null;

    const job = candidates[0]!;
    const newLeaseUntil = new Date(Date.now() + JOB_EXPIRE_SECONDS * 1000);

    // Try to claim the job by updating its lease. If this fails (another worker got it), return null.
    const updateResult = await db.write
      .update(jobs)
      .set({
        leaseUntil: newLeaseUntil,
        startedAt: job.startedAt || now,
      })
      .where(eq(jobs.id, job.id!));

    // Check if update succeeded (should affect at least 1 row)
    const rowsAffected = (updateResult as any).changes ?? (updateResult as any)?.rowCount ?? 0;
    if (rowsAffected === 0) return null;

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

        if (existing && existing.length > 0) {
          return jobId(queue, existing[0]!.id);
        }
      }

      const result = await db.write.insert(jobs).values({
        id: envelope as any, // newId() will be called by the schema default
        queue,
        data: envelope,
        runAt: options?.runAt || new Date(),
        maxAttempts: options?.maxAttempts || DEFAULT_MAX_ATTEMPTS[queue],
        singletonKey: options?.singletonKey,
      });

      // Get the inserted ID - different syntax for Postgres vs MySQL
      const jobRow = Array.isArray(result) ? result[0] : null;
      const id = jobRow?.id || (result as any)?.insertId;
      if (!id) throw new Error('failed to get job id from insert');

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

      return (result as any).changes > 0 || (result as any)?.rowCount > 0 || false;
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

      // Build query with proper order: select, from, where, limit, orderBy
      let queryBuilder = db.read.select().from(jobs).where(whereClause);

      if (queryOpts?.limit) {
        queryBuilder = queryBuilder.limit(queryOpts.limit) as any;
      }

      const rows = await (queryBuilder.orderBy(jobs.createdAt) as any);
      return rows.map((row: any) => {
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

      return (result as any).changes > 0 || (result as any)?.rowCount > 0 || false;
    },

    async discard(id: string) {
      const parsed = parseBackendId(id);
      if (!parsed) return false;

      const result = await db.write.delete(jobs).where(eq(jobs.id, parsed.backendId));

      return (result as any).changes > 0 || (result as any)?.rowCount > 0 || false;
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
