// k6/webhook-ingestion.js — baseline for POST /webhooks/meta (spec §13.4, §17.5): no session, no
// CSRF header (public route outside the /v1|/auth|/platform prefixes, apps/api/src/plugins/
// security.ts), authenticated instead by an HMAC-SHA256 body signature (§14.4-adjacent, verified
// in apps/api/src/modules/integrations/service.ts). This route's rate-limit override is
// deliberately generous (10000/minute, spec §12.4) to accommodate real provider traffic, so this
// script is the one place in this suite meant to be pushed hard.
//
// Every entry here targets an external asset id that isn't routed to a real channel, so the
// handler logs "unrouted asset id; dropping" and returns straight away — this measures the
// signature-verification + routing-lookup overhead, not full message processing. Provision a
// real channel and use its external id (K6_WEBHOOK_EXTERNAL_ID) to load-test the full path
// including the `webhooks` queue enqueue.
//
// Usage: k6 run -e BASE_URL=... -e K6_META_APP_SECRET=... k6/webhook-ingestion.js
import http from 'k6/http';
import { check } from 'k6';
import { hmac } from 'k6/crypto';

import { BASE_URL, META_APP_SECRET } from './lib/config.js';

const EXTERNAL_ID = __ENV.K6_WEBHOOK_EXTERNAL_ID || 'k6-load-test-unrouted-id';

export const options = {
  scenarios: {
    webhook_ingestion: {
      executor: 'ramping-arrival-rate',
      startRate: 50,
      timeUnit: '1m',
      preAllocatedVUs: 20,
      maxVUs: 100,
      stages: [
        { duration: '30s', target: 600 },
        { duration: '1m', target: 600 },
        { duration: '30s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<2000'],
    http_req_failed: ['rate<0.01'],
  },
};

export function setup() {
  if (!META_APP_SECRET) {
    throw new Error(
      'K6_META_APP_SECRET must be set to META_APP_SECRET from mjolnir.config. See docs/perf.md.',
    );
  }
}

export default function () {
  const body = JSON.stringify({
    object: 'page',
    entry: [
      {
        id: EXTERNAL_ID,
        time: Date.now(),
        changes: [{ field: 'messages', value: { k6: true } }],
      },
    ],
  });
  const signature = 'sha256=' + hmac('sha256', META_APP_SECRET, body, 'hex');

  const res = http.post(`${BASE_URL}/webhooks/meta`, body, {
    headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signature },
    tags: { name: 'webhook_meta' },
  });
  check(res, {
    'status is 200': (r) => r.status === 200,
    'not rate-limited': (r) => r.status !== 429,
  });
}
