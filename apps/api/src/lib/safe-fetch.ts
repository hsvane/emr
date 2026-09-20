/**
 * Outbound HTTP (spec §14.5). Every call the API makes to the outside world goes through
 * `safeFetch`, which:
 *
 * - allows only `http:`/`https:` URLs;
 * - resolves the host and refuses private, loopback, link-local and other non-public addresses,
 *   at connect time (through a guarded DNS `lookup`, so rebinding cannot bypass the check) unless
 *   the host is explicitly allow-listed;
 * - follows redirects itself, re-validating every hop and capping the count;
 * - enforces a total timeout and a maximum body size;
 * - records `outbound.slow` in the performance stream.
 */
import { lookup, type LookupAddress, type LookupOptions } from 'node:dns';
import { BlockList, isIP } from 'node:net';

import {
  Agent,
  Headers,
  Response,
  fetch as undiciFetch,
  type HeadersInit,
  type RequestInit,
} from 'undici';

import { perf } from './perf.js';

export type SafeFetchErrorCode =
  | 'invalid_url'
  | 'unsupported_protocol'
  | 'blocked_host'
  | 'dns_failed'
  | 'too_many_redirects'
  | 'body_too_large'
  | 'timeout'
  | 'network_error';

export class SafeFetchError extends Error {
  override readonly name = 'SafeFetchError';

  constructor(
    readonly code: SafeFetchErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

export interface SafeFetchOptions extends Omit<RequestInit, 'redirect' | 'dispatcher'> {
  /** Total time budget including redirects, default 15 s. */
  timeoutMs?: number;
  /** Redirect hops to follow, default 5; `0` returns the redirect response itself. */
  maxRedirects?: number;
  /** Maximum response body size in bytes, default 10 MiB. */
  maxBodyBytes?: number;
  /**
   * Host names (exact, case-insensitive) that may resolve to non-public addresses, e.g. an
   * internal LibreTranslate container configured by the operator.
   */
  allowHosts?: string[];
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_REDIRECTS = 5;
const DEFAULT_MAX_BODY_BYTES = 10 * 1024 * 1024;

/** Non-public ranges (RFC 1918, loopback, link-local, CGNAT, multicast, reserved, ULA…). */
const BLOCKED = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const) {
  BLOCKED.addSubnet(net, prefix, 'ipv4');
}
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fe80::', 10],
  ['fc00::', 7],
  ['ff00::', 8],
  ['2001:db8::', 32],
] as const) {
  BLOCKED.addSubnet(net, prefix, 'ipv6');
}

/** True when `address` is a literal IP outside every blocked range. */
export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 0) return false;
  return !BLOCKED.check(address, version === 4 ? 'ipv4' : 'ipv6');
}

function normalizeHost(host: string): string {
  return host.toLowerCase().replace(/^\[|\]$/g, '');
}

/**
 * DNS lookup handed to the undici connector: resolves with the system resolver and drops every
 * non-public address, so the socket can only ever connect to an address that passed the check.
 */
function createGuardedLookup(allowHosts: Set<string>) {
  return function guardedLookup(
    hostname: string,
    options: LookupOptions | number,
    callback: (...args: unknown[]) => void,
  ): void {
    const opts: LookupOptions = typeof options === 'number' ? { family: options } : options;
    lookup(hostname, { ...opts, all: true }, (err, addresses: LookupAddress[]) => {
      if (err) {
        callback(err);
        return;
      }
      const allowed = allowHosts.has(normalizeHost(hostname))
        ? addresses
        : addresses.filter((entry) => isPublicAddress(entry.address));
      const first = allowed[0];
      if (!first) {
        callback(
          new SafeFetchError('blocked_host', `${hostname} resolves to a non-public address`),
        );
        return;
      }
      if (opts.all) callback(null, allowed);
      else callback(null, first.address, first.family);
    });
  };
}

const agents = new Map<string, Agent>();

function agentFor(allowHosts: string[]): Agent {
  const normalized = [...new Set(allowHosts.map(normalizeHost))].sort();
  const key = normalized.join(',');
  let agent = agents.get(key);
  if (!agent) {
    const guarded = createGuardedLookup(new Set(normalized));
    agent = new Agent({ connect: { lookup: guarded as unknown as typeof lookup } });
    agents.set(key, agent);
  }
  return agent;
}

/** Closes every pooled connection (tests, shutdown). */
export async function closeSafeFetchAgents(): Promise<void> {
  const open = [...agents.values()];
  agents.clear();
  await Promise.all(open.map((agent) => agent.close()));
}

function parseUrl(input: string | URL): URL {
  let url: URL;
  try {
    url = input instanceof URL ? input : new URL(input);
  } catch (err) {
    throw new SafeFetchError('invalid_url', `invalid URL: ${String(input)}`, { cause: err });
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SafeFetchError('unsupported_protocol', `unsupported protocol ${url.protocol}`);
  }
  return url;
}

function assertLiteralHostAllowed(url: URL, allowHosts: Set<string>): void {
  const host = normalizeHost(url.hostname);
  if (allowHosts.has(host)) return;
  if (isIP(host) !== 0 && !isPublicAddress(host)) {
    throw new SafeFetchError('blocked_host', `${host} is not a public address`);
  }
}

function translateError(err: unknown, url: URL): never {
  if (err instanceof SafeFetchError) throw err;
  const cause = err instanceof Error ? err.cause : undefined;
  if (cause instanceof SafeFetchError) throw cause;
  if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
    throw new SafeFetchError('timeout', `request to ${url.host} timed out`, { cause: err });
  }
  const code = (cause as { code?: string } | undefined)?.code;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'EAI_FAIL') {
    throw new SafeFetchError('dns_failed', `could not resolve ${url.hostname}`, { cause: err });
  }
  throw new SafeFetchError('network_error', `request to ${url.host} failed`, { cause: err });
}

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

function limitBody(response: Response, maxBodyBytes: number): Response {
  const declared = Number(response.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > maxBodyBytes) {
    void response.body?.cancel();
    throw new SafeFetchError('body_too_large', `response body exceeds ${maxBodyBytes} bytes`);
  }
  if (!response.body) return response;
  let received = 0;
  const limiter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (received > maxBodyBytes) {
        controller.error(
          new SafeFetchError('body_too_large', `response body exceeds ${maxBodyBytes} bytes`),
        );
        return;
      }
      controller.enqueue(chunk);
    },
  });
  return new Response(response.body.pipeThrough(limiter), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

export async function safeFetch(
  input: string | URL,
  options: SafeFetchOptions = {},
): Promise<Response> {
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxRedirects = DEFAULT_MAX_REDIRECTS,
    maxBodyBytes = DEFAULT_MAX_BODY_BYTES,
    allowHosts = [],
    signal: userSignal,
    method: initialMethod,
    body: initialBody,
    headers: initialHeaders,
    ...init
  } = options;

  const allow = new Set(allowHosts.map(normalizeHost));
  const dispatcher = agentFor(allowHosts);
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = userSignal ? AbortSignal.any([timeoutSignal, userSignal]) : timeoutSignal;

  let url = parseUrl(input);
  let method = (initialMethod ?? 'GET').toUpperCase();
  let body = initialBody;
  const headers = new Headers(initialHeaders as HeadersInit | undefined);
  const started = performance.now();

  for (let hop = 0; ; hop += 1) {
    assertLiteralHostAllowed(url, allow);
    let response: Response;
    try {
      response = await undiciFetch(url, {
        ...init,
        ...(body === undefined ? {} : { body }),
        method,
        headers,
        signal,
        dispatcher,
        redirect: 'manual',
      });
    } catch (err) {
      translateError(err, url);
    }

    const location = response.headers.get('location');
    if (!isRedirect(response.status) || !location || maxRedirects === 0) {
      perf.record('outbound.slow', {
        host: url.host,
        method,
        status: response.status,
        durationMs: performance.now() - started,
      });
      return limitBody(response, maxBodyBytes);
    }

    void response.body?.cancel();
    if (hop >= maxRedirects) {
      throw new SafeFetchError('too_many_redirects', `more than ${maxRedirects} redirects`);
    }
    const next = parseUrl(new URL(location, url));
    if (next.origin !== url.origin) {
      headers.delete('authorization');
      headers.delete('cookie');
    }
    if (
      response.status === 303 ||
      ((response.status === 301 || response.status === 302) && method === 'POST')
    ) {
      method = 'GET';
      body = undefined;
      headers.delete('content-type');
      headers.delete('content-length');
    }
    url = next;
  }
}
