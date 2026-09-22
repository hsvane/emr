// k6/list-endpoints.js — baseline for a typical paginated list route (spec §10.4 pagination,
// §17.5). Uses GET /v1/users: every tenant has at least the seeded owner, so the route always
// has something to serialize even on a fresh checkout, unlike most other list routes.
//
// Usage: k6 run -e BASE_URL=... -e K6_EMAIL=... -e K6_PASSWORD=... k6/list-endpoints.js
import http from 'k6/http';
import { check, sleep } from 'k6';

import { BASE_URL, CSRF_HEADERS, login, vuJar } from './lib/config.js';

export const options = {
  scenarios: {
    list_users: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 20 },
        { duration: '1m', target: 20 },
        { duration: '30s', target: 0 },
      ],
    },
  },
  thresholds: {
    // perf.slow_request_ms default (§17.5): anything past this is already logged as slow.
    http_req_duration: ['p(95)<2000'],
    http_req_failed: ['rate<0.01'],
  },
};

export default function () {
  if (__ITER === 0) {
    login(http, check);
  }

  const res = http.get(`${BASE_URL}/v1/users?limit=25`, {
    headers: CSRF_HEADERS,
    tags: { name: 'list_users' },
    jar: vuJar(http),
  });
  check(res, {
    'status is 200': (r) => r.status === 200,
    'has items array': (r) => {
      try {
        return Array.isArray(JSON.parse(r.body).items);
      } catch {
        return false;
      }
    },
  });
  sleep(1);
}
