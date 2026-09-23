/**
 * Optional OpenTelemetry tracing (spec §17.4, Stage 9), gated by `LOG_OTEL_EXPORTER_URL` (§5.3;
 * empty = off). `startTracing` is a no-op until an exporter URL is configured, so importing this
 * module has no effect in the default (untraced) setup.
 *
 * Fastify's hook lifecycle (`onRequest`/`onResponse` run as separate callback invocations, not one
 * continuous call stack) doesn't give OTel's `context.with()` anything to wrap for automatic
 * parent/child propagation without adopting an auto-instrumentation package. Rather than take that
 * on, spans here are independent and flat — one per HTTP request, DB query or job run — carrying
 * `tenantId` and `requestId` as explicit attributes for correlation, the same pattern the codebase
 * already uses for `perf.record()` events and Loki structured metadata. DB query events
 * (`packages/db/src/types.ts`'s `QueryEvent`) are emitted by a listener bound once at boot with no
 * per-request context, so DB spans carry `tenantId` only, never `requestId` — a pre-existing
 * limitation, not something introduced here.
 *
 * Each span's duration is known only after the operation completes, so spans are recorded
 * retroactively via OTel's supported pattern: `startSpan` with an explicit `startTime` in the past,
 * immediately followed by `end(endTime)`.
 */
import { trace, type Span, type Tracer } from '@opentelemetry/api';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor, NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';

import type { MjolnirConfig } from '@mjolnir/config';

let started = false;

/** Registers the OTLP/HTTP exporter for this process. No-op when tracing is disabled or already started. */
export function startTracing(
  config: Pick<MjolnirConfig, 'LOG_OTEL_EXPORTER_URL'>,
  service: 'api' | 'worker',
): void {
  if (!config.LOG_OTEL_EXPORTER_URL || started) return;
  started = true;
  const provider = new NodeTracerProvider({
    resource: resourceFromAttributes({ [ATTR_SERVICE_NAME]: `mjolnir-${service}` }),
    spanProcessors: [
      new BatchSpanProcessor(new OTLPTraceExporter({ url: config.LOG_OTEL_EXPORTER_URL })),
    ],
  });
  provider.register();
}

const tracer: Tracer = trace.getTracer('mjolnir');

function recordSpan(
  name: string,
  attributes: Record<string, string | number | boolean>,
  durationMs: number,
): void {
  if (!started) return;
  const endTime = new Date();
  const startTime = new Date(endTime.getTime() - Math.max(durationMs, 0));
  const span: Span = tracer.startSpan(name, { startTime, attributes });
  span.end(endTime);
}

export function recordHttpSpan(fields: {
  route: string;
  method: string;
  status: number;
  durationMs: number;
  requestId: string;
  tenantId?: string;
}): void {
  const { route, method, status, durationMs, requestId, tenantId } = fields;
  recordSpan(
    `HTTP ${method} ${route}`,
    {
      'http.route': route,
      'http.method': method,
      'http.status_code': status,
      requestId,
      ...(tenantId ? { tenantId } : {}),
    },
    durationMs,
  );
}

export function recordDbSpan(fields: { pool: string; durationMs: number; error?: boolean }): void {
  const { pool, durationMs, error } = fields;
  const tenantId = pool.startsWith('tenant:') ? pool.slice('tenant:'.length) : undefined;
  recordSpan(
    'db.query',
    {
      'db.pool': pool,
      error: Boolean(error),
      ...(tenantId ? { tenantId } : {}),
    },
    durationMs,
  );
}

export function recordJobSpan(fields: {
  name: string;
  status: string;
  durationMs: number;
  tenantId: string;
  requestId: string;
}): void {
  const { name, status, durationMs, tenantId, requestId } = fields;
  recordSpan(
    'job.run',
    { 'job.name': name, 'job.status': status, tenantId, requestId },
    durationMs,
  );
}
