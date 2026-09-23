// k6/login.js — baseline for POST /auth/login (spec §9.2, §17.5).
//
// The `auth` rate-limit class is IP-keyed at 60/minute for the whole of /auth/* (spec §12.4),
// deliberately so a shared IP's brute-force attempts can't be spread across sessions. A load
// test from a single k6 client IS that shared IP, so this script caps itself at 40/minute
// (comfortably under the limit, leaving room for other /auth/* traffic) rather than measuring
// 429s instead of login latency. To measure throughput above the limit, run from multiple
// source IPs (several k6 instances, e.g. one per CI runner or region) and sum the results.
//
// Usage: k6 run -e BASE_URL=... -e K6_EMAIL=... -e K6_PASSWORD=... k6/login.js
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

import { BASE_URL, CSRF_HEADERS, requireCredentials, EMAIL, PASSWORD } from './lib/config.js';

const loginDuration = new Trend('mjolnir_login_duration', true);

export const options = {
  scenarios: {
    login: {
      executor: 'constant-arrival-rate',
      rate: 40,
      timeUnit: '1m',
      duration: __ENV.K6_DURATION || '2m',
      preAllocatedVUs: 10,
      maxVUs: 30,
    },
  },
  thresholds: {
    // perf.slow_request_ms default is 2000 (§17.5); login does an Argon2id hash on every
    // attempt (§14.3) on top of that, so the bar here is intentionally a bit looser.
    mjolnir_login_duration: ['p(95)<2500'],
    http_req_failed: ['rate<0.01'],
  },
};

export function setup() {
  requireCredentials();
}

export default function () {
  const res = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email: EMAIL, password: PASSWORD }),
    {
      headers: { 'Content-Type': 'application/json', ...CSRF_HEADERS },
      tags: { name: 'auth_login' },
    },
  );
  loginDuration.add(res.timings.duration);
  check(res, {
    'status is 200': (r) => r.status === 200,
    'not rate-limited (raise K6_EMAIL/PASSWORD VUs or lower rate if this fails)': (r) =>
      r.status !== 429,
  });
  sleep(1);
}
