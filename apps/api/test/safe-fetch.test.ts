import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import pino from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { captureStream } from './helpers.js';
import { PERF_DEFAULTS, perf } from '../src/lib/perf.js';
import {
  SafeFetchError,
  closeSafeFetchAgents,
  isPublicAddress,
  safeFetch,
} from '../src/lib/safe-fetch.js';

async function expectCode(promise: Promise<unknown>, code: SafeFetchError['code']): Promise<void> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(SafeFetchError);
    expect((err as SafeFetchError).code).toBe(code);
    return;
  }
  throw new Error(`expected SafeFetchError ${code}`);
}

describe('isPublicAddress', () => {
  it('rejects private, loopback, link-local and reserved ranges', () => {
    for (const address of [
      '10.0.0.1',
      '127.0.0.1',
      '169.254.169.254',
      '172.16.5.5',
      '192.168.1.1',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      'fe80::1',
      'fd00::1',
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });

  it('accepts public addresses', () => {
    expect(isPublicAddress('93.184.216.34')).toBe(true);
    expect(isPublicAddress('2606:2800:220:1:248:1893:25c8:1946')).toBe(true);
  });
});

describe('safeFetch', () => {
  let server: Server;
  let base: string;
  const perfLogs = captureStream();

  beforeAll(async () => {
    server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      switch (url.pathname) {
        case '/ok':
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              ok: true,
              method: req.method,
              auth: req.headers.authorization ?? null,
            }),
          );
          return;
        case '/loop':
          res.writeHead(302, { location: '/loop' });
          res.end();
          return;
        case '/redirect':
          res.writeHead(303, { location: '/ok' });
          res.end();
          return;
        case '/big':
          res.writeHead(200, {
            'content-type': 'application/octet-stream',
            'content-length': String(64 * 1024),
          });
          res.end(Buffer.alloc(64 * 1024));
          return;
        case '/big-chunked': {
          res.writeHead(200, { 'content-type': 'application/octet-stream' });
          for (let i = 0; i < 8; i += 1) res.write(Buffer.alloc(16 * 1024));
          res.end();
          return;
        }
        case '/slow':
          setTimeout(() => {
            res.writeHead(200);
            res.end('late');
          }, 300);
          return;
        default:
          res.writeHead(404);
          res.end();
      }
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    perf.configure({
      logger: pino(
        { level: 'warn', formatters: { level: (label) => ({ level: label }) } },
        perfLogs,
      ),
    });
  });

  afterAll(async () => {
    await closeSafeFetchAgents();
    await new Promise<void>((done) => server.close(() => done()));
    perf.setThresholds(PERF_DEFAULTS);
  });

  it('refuses non-http protocols and invalid URLs', async () => {
    await expectCode(safeFetch('ftp://example.com/x'), 'unsupported_protocol');
    await expectCode(safeFetch('not a url'), 'invalid_url');
  });

  it('refuses literal private addresses without touching the network', async () => {
    await expectCode(safeFetch(`${base}/ok`), 'blocked_host');
    await expectCode(safeFetch('http://10.0.0.1/'), 'blocked_host');
    await expectCode(safeFetch('http://[::1]/'), 'blocked_host');
  });

  it('refuses host names that resolve to private addresses', async () => {
    // Port 9 is on the fetch 'bad ports' list and would fail before the lookup runs.
    await expectCode(safeFetch('http://localhost:65000/'), 'blocked_host');
  });

  it('allows explicitly allow-listed hosts', async () => {
    const res = await safeFetch(`${base}/ok`, { allowHosts: ['127.0.0.1'] });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, method: 'GET' });
  });

  it('follows redirects and turns 303 into GET', async () => {
    const res = await safeFetch(`${base}/redirect`, {
      allowHosts: ['127.0.0.1'],
      method: 'POST',
      body: 'payload',
      headers: { 'content-type': 'text/plain' },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, method: 'GET' });
  });

  it('caps the number of redirects', async () => {
    await expectCode(
      safeFetch(`${base}/loop`, { allowHosts: ['127.0.0.1'], maxRedirects: 3 }),
      'too_many_redirects',
    );
  });

  it('caps the body size from content-length and while streaming', async () => {
    await expectCode(
      safeFetch(`${base}/big`, { allowHosts: ['127.0.0.1'], maxBodyBytes: 1024 }),
      'body_too_large',
    );
    const res = await safeFetch(`${base}/big-chunked`, {
      allowHosts: ['127.0.0.1'],
      maxBodyBytes: 32 * 1024,
    });
    await expectCode(res.arrayBuffer(), 'body_too_large');
  });

  it('times out', async () => {
    await expectCode(
      safeFetch(`${base}/slow`, { allowHosts: ['127.0.0.1'], timeoutMs: 50 }),
      'timeout',
    );
  });

  it('records outbound.slow when the call exceeds the threshold', async () => {
    perf.setThresholds({ slow_outbound_ms: 100 });
    perfLogs.lines.length = 0;
    const res = await safeFetch(`${base}/slow`, { allowHosts: ['127.0.0.1'] });
    expect(await res.text()).toBe('late');
    const line = perfLogs.lines.find((entry) => entry.event === 'outbound.slow');
    expect(line).toMatchObject({ level: 'warn', method: 'GET', status: 200, thresholdMs: 100 });
    expect(line?.host).toBe(new URL(base).host);
  });
});
