/**
 * `JobQueue` (spec §12.1, §12.5): the transport for background work. One backend queue per
 * name of `QUEUES`; every job carries the envelope `{ name, tenantId, payload, requestId?,
 * actor? }` and the handler of the runtime dispatches on `name`. `pg-boss` implements it on
 * the system database (`sql` backend) and BullMQ on Redis; the in-memory queue runs handlers
 * inline and serves the tests and DB-less processes.
 */
import type { Logger } from 'pino';

export const QUEUES = [
  'default',
  'email',
  'webhooks',
  'messaging',
  'publishing',
  'translation',
  'maintenance',
  'tenant',
  'tasks',
  'ai',
] as const;

export type QueueName = (typeof QUEUES)[number];

export function isQueueName(value: string): value is QueueName {
  return (QUEUES as readonly string[]).includes(value);
}

/** Default attempts per queue (spec §12.5); `tasks` and `ai` are set per type. */
export const DEFAULT_MAX_ATTEMPTS: Record<QueueName, number> = {
  default: 5,
  email: 5,
  webhooks: 10,
  messaging: 5,
  publishing: 5,
  translation: 5,
  maintenance: 5,
  tenant: 5,
  tasks: 1,
  ai: 1,
};

/** Base delay between attempts; backends apply exponential backoff on top. */
export const RETRY_DELAY_SECONDS = 30;
/** A job still `active` after this long is considered lost and retried. */
export const JOB_EXPIRE_SECONDS = 30 * 60;

export interface JobActor {
  actorType: 'user' | 'api_key' | 'system';
  actorId?: string;
}

export interface JobEnvelope {
  name: string;
  tenantId: string;
  payload: Record<string, unknown>;
  requestId?: string;
  actor?: JobActor;
}

export interface EnqueueOptions {
  runAt?: Date;
  maxAttempts?: number;
  /** Deduplicates: a queued job with the same key is not enqueued twice. */
  singletonKey?: string;
}

export interface QueuedJob extends JobEnvelope {
  /** `<queue>:<backend id>`; opaque to callers. */
  id: string;
  queue: QueueName;
  attempt: number;
  maxAttempts: number;
  /** Aborted when the job is cancelled or its lease expires. */
  signal: AbortSignal;
}

export type JobHandler = (job: QueuedJob) => Promise<void>;

export interface WorkOptions {
  concurrency?: number;
}

export interface QueueStats {
  queue: QueueName;
  queued: number;
  active: number;
  failed: number;
  scheduled: number;
}

export interface DeadLetter extends JobEnvelope {
  id: string;
  queue: QueueName;
  attempts: number;
  maxAttempts: number;
  error: string | null;
  createdAt: Date;
  failedAt: Date | null;
}

export interface DeadLetterQuery {
  tenantId?: string;
  limit?: number;
}

export interface JobQueue {
  readonly backend: 'memory' | 'pg-boss' | 'bullmq' | 'sql';
  /** Prepares queues; `work` registrations before `start` take effect when it runs. */
  start(): Promise<void>;
  enqueue(queue: QueueName, job: JobEnvelope, options?: EnqueueOptions): Promise<string>;
  work(queue: QueueName, handler: JobHandler, options?: WorkOptions): Promise<void>;
  /** Cancels a queued job; returns `false` when it is not queued any more. */
  cancel(id: string): Promise<boolean>;
  stats(): Promise<QueueStats[]>;
  /** Jobs that exhausted their attempts, newest first (spec §12.5). */
  deadLetters(query?: DeadLetterQuery): Promise<DeadLetter[]>;
  /** Re-enqueues a dead letter on its original queue with fresh attempts. */
  retry(id: string): Promise<boolean>;
  /** Drops a dead letter. */
  discard(id: string): Promise<boolean>;
  /** Stops taking jobs and waits for the running ones (bounded). */
  stop(): Promise<void>;
  close(): Promise<void>;
}

export function jobId(queue: QueueName, backendId: string): string {
  return `${queue}:${backendId}`;
}

export function parseJobId(id: string): { queue: QueueName; backendId: string } | null {
  const at = id.indexOf(':');
  if (at <= 0) return null;
  const queue = id.slice(0, at);
  if (!isQueueName(queue)) return null;
  return { queue, backendId: id.slice(at + 1) };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface PendingJob {
  job: QueuedJob;
  runAt: number;
  controller: AbortController;
  singletonKey: string | undefined;
  options: EnqueueOptions;
}

interface MemoryDeadLetter extends DeadLetter {
  options: EnqueueOptions;
}

export interface MemoryJobQueueOptions {
  log?: Logger;
  now?: () => number;
  /**
   * `true` keeps every job queued until `drain()`; the default runs a job inline when a
   * handler for its queue exists and `runAt` is not in the future.
   */
  hold?: boolean;
}

export interface MemoryJobQueue extends JobQueue {
  /** Runs every due job (or every job with `includeFuture`) and returns how many ran. */
  drain(options?: { includeFuture?: boolean }): Promise<number>;
  /** Jobs waiting for `drain` or their `runAt`. */
  pending(): QueuedJob[];
  hold: boolean;
}

/**
 * In-memory queue. Handlers run inline inside `enqueue` so a test observes the effects of a
 * job (an email sent, a row written) right after the request that enqueued it; failures
 * retry immediately up to `maxAttempts` and then land in the dead letters, exactly as the
 * durable backends do over time.
 */
export function createMemoryJobQueue(options: MemoryJobQueueOptions = {}): MemoryJobQueue {
  const now = options.now ?? Date.now;
  const log = options.log;
  const handlers = new Map<QueueName, JobHandler>();
  const pending = new Map<string, PendingJob>();
  const dead = new Map<string, MemoryDeadLetter>();
  let sequence = 0;
  let active = 0;
  let stopped = false;

  const run = async (entry: PendingJob): Promise<void> => {
    const handler = handlers.get(entry.job.queue);
    if (!handler) return;
    pending.delete(entry.job.id);
    active += 1;
    let lastError: unknown = null;
    try {
      for (let attempt = 1; attempt <= entry.job.maxAttempts; attempt += 1) {
        try {
          await handler({ ...entry.job, attempt });
          return;
        } catch (error) {
          lastError = error;
          log?.warn(
            { err: error, jobId: entry.job.id, name: entry.job.name, attempt },
            'job attempt failed',
          );
        }
      }
      dead.set(entry.job.id, {
        ...entry.job,
        attempts: entry.job.maxAttempts,
        error: errorMessage(lastError),
        createdAt: new Date(entry.runAt),
        failedAt: new Date(now()),
        options: entry.options,
      });
    } finally {
      active -= 1;
    }
  };

  const queue: MemoryJobQueue = {
    backend: 'memory',
    hold: options.hold ?? false,
    async start() {
      stopped = false;
    },
    async enqueue(queueName, envelope, opts = {}) {
      if (opts.singletonKey) {
        for (const entry of pending.values()) {
          if (entry.job.queue === queueName && entry.singletonKey === opts.singletonKey) {
            return entry.job.id;
          }
        }
      }
      sequence += 1;
      const controller = new AbortController();
      const job: QueuedJob = {
        ...envelope,
        id: jobId(queueName, String(sequence)),
        queue: queueName,
        attempt: 0,
        maxAttempts: opts.maxAttempts ?? DEFAULT_MAX_ATTEMPTS[queueName],
        signal: controller.signal,
      };
      const entry: PendingJob = {
        job,
        runAt: opts.runAt?.getTime() ?? now(),
        controller,
        singletonKey: opts.singletonKey,
        options: opts,
      };
      pending.set(job.id, entry);
      if (!queue.hold && !stopped && entry.runAt <= now() && handlers.has(queueName)) {
        await run(entry);
      }
      return job.id;
    },
    async work(queueName, handler) {
      handlers.set(queueName, handler);
    },
    async cancel(id) {
      const entry = pending.get(id);
      if (!entry) return false;
      entry.controller.abort();
      pending.delete(id);
      return true;
    },
    async stats() {
      return QUEUES.map((name) => {
        let queued = 0;
        let scheduled = 0;
        for (const entry of pending.values()) {
          if (entry.job.queue !== name) continue;
          if (entry.runAt > now()) scheduled += 1;
          else queued += 1;
        }
        let failed = 0;
        for (const letter of dead.values()) if (letter.queue === name) failed += 1;
        return { queue: name, queued, active: name === 'default' ? active : 0, failed, scheduled };
      });
    },
    async deadLetters(query = {}) {
      const list = [...dead.values()]
        .filter((letter) => !query.tenantId || letter.tenantId === query.tenantId)
        .sort((a, b) => (b.failedAt?.getTime() ?? 0) - (a.failedAt?.getTime() ?? 0));
      return list.slice(0, query.limit ?? 100).map(({ options: _options, ...letter }) => letter);
    },
    async retry(id) {
      const letter = dead.get(id);
      if (!letter) return false;
      dead.delete(id);
      const envelope: JobEnvelope = {
        name: letter.name,
        tenantId: letter.tenantId,
        payload: letter.payload,
        ...(letter.requestId ? { requestId: letter.requestId } : {}),
        ...(letter.actor ? { actor: letter.actor } : {}),
      };
      await queue.enqueue(letter.queue, envelope, {
        ...letter.options,
        maxAttempts: letter.maxAttempts,
      });
      return true;
    },
    async discard(id) {
      return dead.delete(id);
    },
    async drain(opts = {}) {
      let ran = 0;
      let progressed = true;
      while (progressed) {
        progressed = false;
        for (const entry of [...pending.values()].sort((a, b) => a.runAt - b.runAt)) {
          if (!handlers.has(entry.job.queue)) continue;
          if (!opts.includeFuture && entry.runAt > now()) continue;
          await run(entry);
          ran += 1;
          progressed = true;
        }
      }
      return ran;
    },
    pending() {
      return [...pending.values()].map((entry) => entry.job);
    },
    async stop() {
      stopped = true;
    },
    async close() {
      stopped = true;
      handlers.clear();
      pending.clear();
    },
  };
  return queue;
}
