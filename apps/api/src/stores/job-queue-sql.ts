/**
 * SQL-based `JobQueue` for MariaDB and other dialects (spec §12.1, §12.5), over the platform
 * `jobs` table. A worker claims a row with a conditional `UPDATE` that only matches while the row
 * is still unleased, so two workers polling the same row never both run it (the loser's update
 * affects no row). A job that exhausted its attempts becomes a dead letter: its `run_at` moves to
 * the fixed sentinel `DEAD_LETTER_RUN_AT`, which no poll reaches. Retries are exponential from
 * RETRY_DELAY_SECONDS; jobs whose lease expires are picked up again.
 */
import { and, asc, desc, eq, gt, gte, isNull, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import type { Logger } from 'pino';

import { newId, type RequestDb } from '@mjolnir/db';
import { jobs } from '@mjolnir/db/schema/platform';
import { affectedRows, jsonGet } from '@mjolnir/db/sql';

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
  /** Poll interval per queue; the default suits production, tests shorten it. */
  pollIntervalMs?: number;
}

/** `run_at` of a dead letter: far past any real schedule, within `datetime(3)` range. */
export const DEAD_LETTER_RUN_AT = new Date('9999-01-01T00:00:00.000Z');
const POLL_INTERVAL_MS = 2_000;
/** Candidates read per claim attempt, so a lost race moves on to the next row. */
const CLAIM_CANDIDATES = 5;
/** `jobs.last_error` is `varchar(2000)`; strict MariaDB rejects longer values. */
const MAX_ERROR_LENGTH = 2000;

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

/** Rows a worker may claim now: due, not dead, and not held by a live lease. */
function claimable(queue: QueueName, now: Date): SQL | undefined {
  return and(
    eq(jobs.queue, queue),
    lte(jobs.runAt, now),
    or(isNull(jobs.leaseUntil), lt(jobs.leaseUntil, now)),
  );
}

/** The envelope as stored; MariaDB hands `json` columns back as text. */
function envelopeOf(row: JobRow): JobEnvelope {
  return (typeof row.data === 'string' ? JSON.parse(row.data) : row.data) as JobEnvelope;
}

export function createSqlJobQueue(options: SqlJobQueueOptions): JobQueue {
  const { db, log } = options;
  const pollIntervalMs = options.pollIntervalMs ?? POLL_INTERVAL_MS;
  const workers = new Map<QueueName, PendingWorker>();
  /** Controllers of the jobs this process is running, by row id (for `cancel`). */
  const running = new Map<string, AbortController>();
  let started = false;
  let polling = false;

  const pollTimers = new Map<QueueName, NodeJS.Timeout>();

  const calculateNextRunAt = (attempt: number): Date => {
    // Exponential backoff: 30s * 2^(attempt-2) from the second attempt, capped at 1 hour.
    const backoffSeconds = Math.min(RETRY_DELAY_SECONDS * Math.pow(2, attempt - 2), 3600);
    return new Date(Date.now() + backoffSeconds * 1000);
  };

  const claimOne = async (queue: QueueName): Promise<JobRow | null> => {
    const now = new Date();
    const candidates = await db.write
      .select()
      .from(jobs)
      .where(claimable(queue, now))
      .orderBy(asc(jobs.runAt), asc(jobs.id))
      .limit(CLAIM_CANDIDATES);
    for (const job of candidates) {
      const leaseUntil = new Date(now.getTime() + JOB_EXPIRE_SECONDS * 1000);
      // The predicate is repeated in the update: only one worker's update can match the row.
      const result = await db.write
        .update(jobs)
        .set({ leaseUntil, startedAt: job.startedAt ?? now })
        .where(and(eq(jobs.id, job.id), claimable(queue, now)));
      if (affectedRows(result) === 1) return { ...job, leaseUntil };
    }
    return null;
  };

  const settle = async (row: JobRow, error: unknown): Promise<void> => {
    const err = error instanceof Error ? error : new Error(String(error));
    const lastError = err.message.slice(0, MAX_ERROR_LENGTH);
    const nextAttempt = row.attempt + 1;
    const exhausted = nextAttempt > row.maxAttempts;
    await db.write
      .update(jobs)
      .set(
        exhausted
          ? { lastError, leaseUntil: null, runAt: DEAD_LETTER_RUN_AT }
          : {
              attempt: nextAttempt,
              lastError,
              leaseUntil: null,
              runAt: calculateNextRunAt(nextAttempt),
            },
      )
      .where(eq(jobs.id, row.id));
    log.warn(
      {
        err,
        queue: row.queue,
        attempt: row.attempt,
        maxAttempts: row.maxAttempts,
        deadLetter: exhausted,
      },
      'job failed',
    );
  };

  const run = async (queue: QueueName, worker: PendingWorker, row: JobRow): Promise<void> => {
    const controller = new AbortController();
    worker.abortControllers.add(controller);
    running.set(row.id, controller);
    try {
      await worker.handler({
        ...envelopeOf(row),
        id: jobId(queue, row.id),
        queue,
        attempt: row.attempt,
        maxAttempts: row.maxAttempts,
        signal: controller.signal,
      });
      await db.write.delete(jobs).where(eq(jobs.id, row.id));
    } catch (error) {
      await settle(row, error);
    } finally {
      worker.abortControllers.delete(controller);
      running.delete(row.id);
    }
  };

  const processQueue = async (queue: QueueName, worker: PendingWorker): Promise<void> => {
    while (polling && worker.abortControllers.size < worker.concurrency) {
      const row = await claimOne(queue);
      if (!row) break;
      void run(queue, worker, row).catch((err) =>
        log.error({ err, queue }, 'job settlement failed'),
      );
    }
  };

  const startPoll = (queue: QueueName, worker: PendingWorker): void => {
    if (pollTimers.has(queue)) return;
    const poll = async (): Promise<void> => {
      if (!polling || workers.get(queue) !== worker) return;
      try {
        await processQueue(queue, worker);
      } catch (error) {
        log.error({ err: error, queue }, 'error polling queue');
      }
      if (polling && workers.get(queue) === worker) {
        const timer = setTimeout(() => void poll(), pollIntervalMs);
        timer.unref();
        pollTimers.set(queue, timer);
      } else {
        pollTimers.delete(queue);
      }
    };
    const timer = setTimeout(() => void poll(), 0);
    timer.unref();
    pollTimers.set(queue, timer);
  };

  const stopPolling = (): void => {
    polling = false;
    for (const timer of pollTimers.values()) clearTimeout(timer);
    pollTimers.clear();
  };

  const count = async (where: SQL | undefined): Promise<number> => {
    const [row] = await db.read
      .select({ n: sql<number>`count(*)` })
      .from(jobs)
      .where(where);
    return Number(row?.n ?? 0);
  };

  return {
    backend: 'sql',

    async start() {
      if (started && polling) return;
      started = true;
      polling = true;
      for (const [queue, worker] of workers) startPoll(queue, worker);
    },

    async enqueue(queue: QueueName, envelope: JobEnvelope, opts = {}) {
      if (opts.singletonKey) {
        // One waiting job per key, as on the other backends: queued or scheduled, not running
        // and not dead. Read from the primary, the check is followed by a write.
        const now = new Date();
        const [existing] = await db.write
          .select({ id: jobs.id })
          .from(jobs)
          .where(
            and(
              eq(jobs.queue, queue),
              eq(jobs.singletonKey, opts.singletonKey),
              lt(jobs.runAt, DEAD_LETTER_RUN_AT),
              or(isNull(jobs.leaseUntil), lt(jobs.leaseUntil, now)),
            ),
          )
          .limit(1);
        if (existing) return jobId(queue, existing.id);
      }
      // Ids are generated by the application, never by the database (spec §7.1), so we know the
      // id before inserting and don't need to read it back from the insert result.
      const id = newId();
      await db.write.insert(jobs).values({
        id,
        queue,
        data: envelope,
        runAt: opts.runAt ?? new Date(),
        maxAttempts: opts.maxAttempts ?? DEFAULT_MAX_ATTEMPTS[queue],
        singletonKey: opts.singletonKey ?? null,
      });
      return jobId(queue, id);
    },

    async work(queue: QueueName, handler: JobHandler, opts = {}) {
      const worker: PendingWorker = {
        handler,
        concurrency: opts.concurrency ?? 1,
        abortControllers: new Set(),
      };
      workers.set(queue, worker);
      const previous = pollTimers.get(queue);
      if (previous) clearTimeout(previous);
      pollTimers.delete(queue);
      if (polling) startPoll(queue, worker);
    },

    async cancel(id: string) {
      const parsed = parseBackendId(id);
      if (!parsed) return false;
      const result = await db.write
        .delete(jobs)
        .where(and(eq(jobs.id, parsed.backendId), eq(jobs.queue, parsed.queue)));
      const deleted = affectedRows(result) > 0;
      if (deleted) running.get(parsed.backendId)?.abort();
      return deleted;
    },

    async stats() {
      const now = new Date();
      const stats: QueueStats[] = [];
      for (const queue of QUEUES) {
        const idle = or(isNull(jobs.leaseUntil), lt(jobs.leaseUntil, now));
        const [queued, active, failed, scheduled] = await Promise.all([
          count(and(eq(jobs.queue, queue), lte(jobs.runAt, now), idle)),
          count(and(eq(jobs.queue, queue), gt(jobs.leaseUntil, now))),
          count(and(eq(jobs.queue, queue), gte(jobs.runAt, DEAD_LETTER_RUN_AT))),
          count(
            and(
              eq(jobs.queue, queue),
              gt(jobs.runAt, now),
              lt(jobs.runAt, DEAD_LETTER_RUN_AT),
              idle,
            ),
          ),
        ]);
        stats.push({ queue, queued, active, failed, scheduled });
      }
      return stats;
    },

    async deadLetters(query = {}) {
      const where = and(
        gte(jobs.runAt, DEAD_LETTER_RUN_AT),
        query.tenantId ? eq(jsonGet(jobs.data, ['tenantId']), query.tenantId) : undefined,
      );
      const base = db.read
        .select()
        .from(jobs)
        .where(where)
        .orderBy(desc(jobs.createdAt), desc(jobs.id));
      const rows = query.limit ? await base.limit(query.limit) : await base;
      return rows.map((row) => ({
        ...envelopeOf(row),
        id: jobId(row.queue as QueueName, row.id),
        queue: row.queue as QueueName,
        attempts: row.attempt,
        maxAttempts: row.maxAttempts,
        error: row.lastError,
        createdAt: row.createdAt,
        failedAt: row.startedAt,
      }));
    },

    async retry(id: string) {
      const parsed = parseBackendId(id);
      if (!parsed) return false;
      const result = await db.write
        .update(jobs)
        .set({ attempt: 1, runAt: new Date(), leaseUntil: null, lastError: null, startedAt: null })
        .where(and(eq(jobs.id, parsed.backendId), gte(jobs.runAt, DEAD_LETTER_RUN_AT)));
      return affectedRows(result) > 0;
    },

    async discard(id: string) {
      const parsed = parseBackendId(id);
      if (!parsed) return false;
      const result = await db.write
        .delete(jobs)
        .where(and(eq(jobs.id, parsed.backendId), gte(jobs.runAt, DEAD_LETTER_RUN_AT)));
      return affectedRows(result) > 0;
    },

    async stop() {
      stopPolling();
      // Let running jobs finish, then abort what is left; their leases expire and another
      // worker picks them up.
      const deadline = Date.now() + 30_000;
      const busy = () => [...workers.values()].some((w) => w.abortControllers.size > 0);
      while (busy() && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 100));
      }
      for (const worker of workers.values()) {
        for (const controller of worker.abortControllers) controller.abort();
      }
    },

    async close() {
      await this.stop();
      workers.clear();
    },
  };
}
