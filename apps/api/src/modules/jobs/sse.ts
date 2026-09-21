/**
 * `GET /v1/events` (spec §12.7): one SSE connection per panel tab, fed by the event bus topics
 * `tenant:<id>:crons|tasks|settings|inbox`. Each process keeps a small ring buffer per tenant so that a
 * reconnecting client with `Last-Event-ID` receives what it missed while it was away; a session
 * may hold at most `MAX_STREAMS_PER_SESSION` streams so that a runaway client cannot pin sockets.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Logger } from 'pino';

import { type TENANT_EVENT_KINDS } from '@mjolnir/schemas';

import { EVENT_KINDS } from './schemas.js';
import { topics } from '../../jobs/runtime.js';
import type { Principal } from '../../lib/context.js';
import { AppError } from '../../lib/problem.js';
import type { EventBus } from '../../stores/event-bus.js';

export const MAX_STREAMS_PER_SESSION = 3;
export const HEARTBEAT_MS = 25_000;
export const RING_SIZE = 100;

export type EventKind = (typeof TENANT_EVENT_KINDS)[number];

interface BufferedEvent {
  id: number;
  kind: EventKind;
  data: string;
}

interface TenantRing {
  seq: number;
  events: BufferedEvent[];
}

export interface EventStream {
  attach(request: FastifyRequest, reply: FastifyReply): void;
  /** Open streams, for tests and the health log. */
  size(): number;
  close(): void;
}

export interface EventStreamOptions {
  bus: EventBus;
  log: Logger;
  heartbeatMs?: number;
}

/** The identity a stream counts against: the session for users, the key for API keys. */
export function streamOwner(principal: Principal): string | null {
  switch (principal.kind) {
    case 'user':
    case 'impersonation':
      return `session:${principal.sessionId}`;
    case 'api_key':
      return `key:${principal.id}`;
    default:
      return null;
  }
}

/** Parses `?topics=crons,tasks` into kinds; unknown names are ignored, none means every kind. */
export function requestedKinds(raw: string | undefined): EventKind[] {
  if (!raw) return [...EVENT_KINDS];
  const wanted = raw
    .split(',')
    .map((part) => part.trim())
    .filter((part): part is EventKind => (EVENT_KINDS as readonly string[]).includes(part));
  return wanted.length > 0 ? [...new Set(wanted)] : [...EVENT_KINDS];
}

function topicOf(tenantId: string, kind: EventKind): string {
  switch (kind) {
    case 'crons':
      return topics.tenantCrons(tenantId);
    case 'tasks':
      return topics.tenantTasks(tenantId);
    case 'inbox':
      return topics.tenantInbox(tenantId);
    default:
      return topics.tenantSettings(tenantId);
  }
}

export function formatEvent(event: BufferedEvent): string {
  return `event: ${event.kind}\nid: ${event.id}\ndata: ${event.data}\n\n`;
}

export function createEventStream(options: EventStreamOptions): EventStream {
  const heartbeatMs = options.heartbeatMs ?? HEARTBEAT_MS;
  const rings = new Map<string, TenantRing>();
  const perOwner = new Map<string, number>();
  const closers = new Set<() => void>();
  let closed = false;

  const ringOf = (tenantId: string): TenantRing => {
    let ring = rings.get(tenantId);
    if (!ring) {
      ring = { seq: 0, events: [] };
      rings.set(tenantId, ring);
    }
    return ring;
  };

  const record = (tenantId: string, kind: EventKind, payload: unknown): BufferedEvent => {
    const ring = ringOf(tenantId);
    ring.seq += 1;
    const event = { id: ring.seq, kind, data: JSON.stringify(payload ?? null) };
    ring.events.push(event);
    if (ring.events.length > RING_SIZE) ring.events.splice(0, ring.events.length - RING_SIZE);
    return event;
  };

  // One bus subscription per tenant (not per client): every open stream of the tenant shares it.
  const tenants = new Map<
    string,
    { unsubscribe: () => void; clients: Set<(event: BufferedEvent) => void> }
  >();

  const join = (tenantId: string, kinds: EventKind[], client: (event: BufferedEvent) => void) => {
    let entry = tenants.get(tenantId);
    if (!entry) {
      const unsubscribes = EVENT_KINDS.map((kind) =>
        options.bus.subscribe(topicOf(tenantId, kind), (payload) => {
          const event = record(tenantId, kind, payload);
          for (const send of tenants.get(tenantId)?.clients ?? []) send(event);
        }),
      );
      entry = { unsubscribe: () => unsubscribes.forEach((fn) => fn()), clients: new Set() };
      tenants.set(tenantId, entry);
    }
    const filtered = (event: BufferedEvent) => {
      if (kinds.includes(event.kind)) client(event);
    };
    entry.clients.add(filtered);
    return () => {
      const current = tenants.get(tenantId);
      if (!current) return;
      current.clients.delete(filtered);
      if (current.clients.size === 0) {
        current.unsubscribe();
        tenants.delete(tenantId);
      }
    };
  };

  return {
    attach(request, reply) {
      if (closed) throw new AppError({ status: 503, code: 'service_unavailable' });
      const ctx = request.ctx;
      const owner = streamOwner(ctx.principal);
      if (!owner) throw new AppError({ status: 401, code: 'unauthorized' });
      const open = perOwner.get(owner) ?? 0;
      if (open >= MAX_STREAMS_PER_SESSION) {
        throw new AppError({ status: 429, code: 'events_limit_reached' });
      }
      perOwner.set(owner, open + 1);

      const kinds = requestedKinds((request.query as { topics?: string }).topics);
      const tenantId = ctx.tenant.id;
      const raw = reply.raw;
      reply.hijack();
      raw.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      raw.write(`retry: 3000\n\n`);

      const write = (chunk: string) => {
        if (!raw.writableEnded && !raw.destroyed) raw.write(chunk);
      };

      // Replay what this process saw since the client's last event id.
      const lastIdHeader = request.headers['last-event-id'];
      const lastId = Number(Array.isArray(lastIdHeader) ? lastIdHeader[0] : lastIdHeader);
      if (Number.isFinite(lastId) && lastId > 0) {
        for (const event of ringOf(tenantId).events) {
          if (event.id > lastId && kinds.includes(event.kind)) write(formatEvent(event));
        }
      }

      const leave = join(tenantId, kinds, (event) => write(formatEvent(event)));
      const heartbeat = setInterval(() => write(': ping\n\n'), heartbeatMs);
      heartbeat.unref();

      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearInterval(heartbeat);
        leave();
        closers.delete(finish);
        const remaining = (perOwner.get(owner) ?? 1) - 1;
        if (remaining <= 0) perOwner.delete(owner);
        else perOwner.set(owner, remaining);
        if (!raw.writableEnded) raw.end();
      };
      closers.add(finish);
      request.raw.on('close', finish);
      raw.on('error', (err) => {
        ctx.log.debug({ err }, 'event stream socket error');
        finish();
      });
      ctx.log.debug({ kinds, owner }, 'event stream opened');
    },
    size() {
      return closers.size;
    },
    close() {
      closed = true;
      for (const finish of [...closers]) finish();
      for (const entry of tenants.values()) entry.unsubscribe();
      tenants.clear();
      rings.clear();
    },
  };
}
