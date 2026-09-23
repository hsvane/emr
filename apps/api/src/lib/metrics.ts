/**
 * Prometheus metrics (spec §17, Stage 9 plan). Unlike `perf.ts`, which only logs a line when a
 * measurement exceeds a threshold, every recording function here is unconditional: `GET /metrics`
 * must reflect total traffic, not just outliers. The registry exists whether or not the route is
 * mounted (`LOG_METRICS_TOKEN` of §5.3 gates the route, not the recording) so nothing here needs
 * a startup order dependency on config.
 */
import { Counter, Gauge, Histogram, Registry } from 'prom-client';

import type { JobQueue } from '../stores/job-queue.js';

export const registry = new Registry();

const httpRequestsTotal = new Counter({
  name: 'http_requests_total',
  help: 'Total HTTP requests handled, by route, method and status code.',
  labelNames: ['route', 'method', 'status'] as const,
  registers: [registry],
});

const httpRequestDurationSeconds = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration in seconds, by route and method.',
  labelNames: ['route', 'method'] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [registry],
});

/** `route` must be the route *pattern* (`request.routeOptions.url`), never the raw URL with ids. */
export function recordHttpRequest(fields: {
  route: string;
  method: string;
  status: number;
  durationMs: number;
}): void {
  httpRequestsTotal.inc({
    route: fields.route,
    method: fields.method,
    status: String(fields.status),
  });
  httpRequestDurationSeconds.observe(
    { route: fields.route, method: fields.method },
    fields.durationMs / 1000,
  );
}

const dbQueriesTotal = new Counter({
  name: 'db_queries_total',
  help: 'Total database queries, by pool category and outcome.',
  labelNames: ['pool', 'outcome'] as const,
  registers: [registry],
});

const dbQueryDurationSeconds = new Histogram({
  name: 'db_query_duration_seconds',
  help: 'Database query duration in seconds, by pool category.',
  labelNames: ['pool'] as const,
  buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [registry],
});

/**
 * `QueryEvent.pool` (packages/db/src/types.ts) is `system`, `system-replica` or `tenant:<id>` —
 * the last one is per-tenant unique in multi-tenant mode. Using it as-is would give this metric
 * unbounded cardinality (Prometheus has no structured-metadata escape hatch the way Loki does —
 * see docs/runbooks/logs-and-grafana.md). Bucketed to the pool *kind* instead; per-tenant slow
 * queries stay visible in Loki via the existing `db.slow_query` performance-stream event.
 */
export function poolCategory(pool: string): 'system' | 'system-replica' | 'tenant' {
  if (pool === 'system') return 'system';
  if (pool === 'system-replica') return 'system-replica';
  return 'tenant';
}

export function recordDbQuery(fields: { pool: string; durationMs: number; error?: boolean }): void {
  const pool = poolCategory(fields.pool);
  dbQueriesTotal.inc({ pool, outcome: fields.error ? 'error' : 'ok' });
  dbQueryDurationSeconds.observe({ pool }, fields.durationMs / 1000);
}

const jobsTotal = new Counter({
  name: 'jobs_total',
  help: 'Total background work run, by kind:name and outcome.',
  labelNames: ['name', 'status'] as const,
  registers: [registry],
});

const jobDurationSeconds = new Histogram({
  name: 'job_duration_seconds',
  help: 'Background work duration in seconds, by kind:name.',
  labelNames: ['name'] as const,
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120],
  registers: [registry],
});

/**
 * `name` is `cron:<key>`, `task:<taskKey>` or `job:<name>` — each drawn from the job/cron/task
 * registry (`apps/api/src/jobs/index.ts`), a fixed set defined by this codebase, not user input,
 * so it stays low-cardinality. Deliberately no `tenantId` label, for the same reason `pool` above
 * is bucketed: per-tenant job outcomes are already the "Jobs: failures and durations" Loki
 * dashboard's job, not this endpoint's.
 */
export function recordJob(fields: {
  name: string;
  status: 'succeeded' | 'failed' | 'cancelled';
  durationMs: number;
}): void {
  jobsTotal.inc({ name: fields.name, status: fields.status });
  jobDurationSeconds.observe({ name: fields.name }, fields.durationMs / 1000);
}

let boundQueue: JobQueue | null = null;

/** Binds the queue whose `stats()` backs `job_queue_depth` (spec §12.1); called once at boot. */
export function bindJobQueue(queue: JobQueue): void {
  boundQueue = queue;
}

// Store metrics (plan's "store" bullet): queue depth is the one store-level number with both a
// stable, bounded label set (`QueueName` is a fixed enum, apps/api/src/stores/job-queue.ts) and
// no existing home in a dashboard, unlike cache hit/miss, which would need instrumenting every
// call site of `CacheStore` for a metric this codebase doesn't otherwise track anywhere yet.
new Gauge({
  name: 'job_queue_depth',
  help: 'Jobs currently in each queue, by queue name and state (queued, active, failed, scheduled).',
  labelNames: ['queue', 'state'] as const,
  registers: [registry],
  async collect() {
    if (!boundQueue) return;
    const stats = await boundQueue.stats();
    for (const s of stats) {
      this.set({ queue: s.queue, state: 'queued' }, s.queued);
      this.set({ queue: s.queue, state: 'active' }, s.active);
      this.set({ queue: s.queue, state: 'failed' }, s.failed);
      this.set({ queue: s.queue, state: 'scheduled' }, s.scheduled);
    }
  },
});
