/**
 * End-of-request observability (spec §4.5 step 8, §17, §17.5): one line per request in the
 * service log, an `http.slow_request` event in the performance stream when the request exceeded
 * `perf.slow_request_ms`, an unconditional `http_requests_total`/`http_request_duration_seconds`
 * recording for `GET /metrics`, and an OpenTelemetry span when tracing is enabled (§17.4). Health
 * probes are logged at `debug` to keep the service log readable, but still counted in the metrics
 * and traces (they are not threshold-gated).
 */
import type { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';

import { recordHttpRequest } from '../lib/metrics.js';
import { perf } from '../lib/perf.js';
import { recordHttpSpan } from '../lib/tracing.js';

const requestLogPlugin: FastifyPluginAsync = async (app) => {
  app.addHook('onResponse', async (request, reply) => {
    const durationMs = Math.round(reply.elapsedTime);
    const route = request.routeOptions.url ?? request.url;
    const fields = {
      method: request.method,
      url: request.url,
      route,
      status: reply.statusCode,
      durationMs,
      ip: request.ip,
    };
    if (route.startsWith('/health/')) {
      request.log.debug(fields, 'request completed');
    } else {
      request.log.info(fields, 'request completed');
    }
    perf.record('http.slow_request', {
      requestId: request.id,
      method: request.method,
      route,
      status: reply.statusCode,
      durationMs,
    });
    recordHttpRequest({ route, method: request.method, status: reply.statusCode, durationMs });
    recordHttpSpan({
      route,
      method: request.method,
      status: reply.statusCode,
      durationMs,
      requestId: request.id,
      tenantId: request.ctx?.tenant.id,
    });
  });
};

export default fp(requestLogPlugin, { name: 'request-log' });
