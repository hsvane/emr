// k6/inbox-read.js — baseline for the inbox read path (spec §11.6, §17.5): list conversations,
// then open one conversation's message history when any exist. A fresh checkout has no
// conversations, so this always exercises the list query and opportunistically the detail one —
// seed some inbound messages first to measure the heavier path realistically.
//
// Usage: k6 run -e BASE_URL=... -e K6_EMAIL=... -e K6_PASSWORD=... k6/inbox-read.js
import http from 'k6/http';
import { check, sleep } from 'k6';

import { BASE_URL, CSRF_HEADERS, login, vuJar } from './lib/config.js';

export const options = {
  scenarios: {
    inbox_read: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 15 },
        { duration: '1m', target: 15 },
        { duration: '30s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<2000'],
    http_req_failed: ['rate<0.01'],
  },
};

export default function () {
  if (__ITER === 0) {
    login(http, check);
  }

  const listRes = http.get(`${BASE_URL}/v1/inbox?limit=25`, {
    headers: CSRF_HEADERS,
    tags: { name: 'inbox_list' },
    jar: vuJar(http),
  });
  check(listRes, { 'list status is 200': (r) => r.status === 200 });

  let firstId = null;
  try {
    const items = JSON.parse(listRes.body).items;
    if (items && items.length > 0) firstId = items[0].id;
  } catch {
    // handled by the check above
  }

  if (firstId) {
    const messagesRes = http.get(`${BASE_URL}/v1/inbox/${firstId}/messages?limit=50`, {
      headers: CSRF_HEADERS,
      tags: { name: 'inbox_messages' },
      jar: vuJar(http),
    });
    check(messagesRes, { 'messages status is 200': (r) => r.status === 200 });
  }

  sleep(1);
}
