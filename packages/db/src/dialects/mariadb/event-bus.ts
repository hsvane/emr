/**
 * Polling EventBus for MariaDB (spec §12.1). This mirrors the Postgres NOTIFY implementation
 * in `dialects/postgres/notify.ts` but polls the migrated `events` table (schema/platform/infra.ts)
 * instead of LISTEN/NOTIFY.
 *
 * Ids are application-generated UUIDv7s (spec §7.7): time-ordered per process, but rows written by
 * several processes can commit out of id order. So the cursor is a `created_at` watermark read
 * with an overlap window, and the ids already delivered inside that window are remembered to drop
 * the repeats. A new bus starts at the current time: it never replays history on boot.
 * Rows older than the retention are pruned by every bus that has subscribers.
 *
 * To be used with the EventBus abstraction in `apps/api/src/stores/event-bus.ts`.
 */
import mysql from 'mysql2/promise';
import type { Logger } from 'pino';

import { newId } from '../../ids.js';

const POLL_INTERVAL_MS = 1_000;
/** How far behind the watermark each poll reads again, for rows that committed late. */
const OVERLAP_MS = 5_000;
const CLEANUP_INTERVAL_MS = 60_000;
const RETENTION_HOURS = 24;
const BATCH = 500;

export interface MysqlEventBusOptions {
  url: string;
  service: string;
  log: Logger;
}

export interface MysqlEventBus {
  /** Writes one event; `payload` is the serialized envelope. */
  publish(topic: string, payload: string): Promise<void>;
  /** Called for every payload received; returns the unsubscribe function. */
  onMessage(handler: (payload: string) => void): () => void;
  close(): Promise<void>;
}

export function createMysqlEventBus(options: MysqlEventBusOptions): MysqlEventBus {
  const log = options.log.child({ component: 'mysql-event-bus' });
  const handlers = new Set<(payload: string) => void>();

  const url = new URL(options.url);
  const connectionOptions: mysql.PoolOptions = {
    host: url.hostname,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username || 'root'),
    password: decodeURIComponent(url.password || ''),
    database: decodeURIComponent(url.pathname.slice(1)),
    timezone: 'Z',
    dateStrings: false,
    connectionLimit: 2,
  };

  // A small pool reconnects on its own after a dropped connection.
  let pool: mysql.Pool | null = null;
  const getPool = () => (pool ??= mysql.createPool(connectionOptions));

  let closed = false;
  let pollTimer: NodeJS.Timeout | null = null;
  let cleanupTimer: NodeJS.Timeout | null = null;
  /** Newest `created_at` seen, in database time; starts at the database clock's now. */
  let watermark: number | null = null;
  /** Ids delivered inside the overlap window, with their `created_at`. */
  const seen = new Map<string, number>();

  const deliver = (raw: string) => {
    for (const handler of handlers) {
      try {
        handler(raw);
      } catch (err) {
        log.error({ err }, 'event handler failed');
      }
    }
  };

  const poll = async (): Promise<void> => {
    if (closed || !handlers.size) return;
    try {
      // The first read only records what already exists: history is never delivered.
      const priming = watermark === null;
      if (watermark === null) {
        const [[now]] = await getPool().query<mysql.RowDataPacket[]>(
          'SELECT UTC_TIMESTAMP(3) AS now',
        );
        watermark = (now as { now: Date }).now.getTime();
      }
      const since = new Date(watermark - OVERLAP_MS);
      const [rows] = await getPool().query<mysql.RowDataPacket[]>(
        'SELECT id, payload, created_at FROM events WHERE created_at >= ? ORDER BY created_at, id LIMIT ?',
        [since, BATCH],
      );
      for (const row of rows as { id: string; payload: unknown; created_at: Date }[]) {
        const at = row.created_at.getTime();
        if (at > watermark) watermark = at;
        if (seen.has(row.id)) continue;
        seen.set(row.id, at);
        if (priming) continue;
        // MariaDB hands JSON columns back as text; MySQL 8 parses them.
        deliver(typeof row.payload === 'string' ? row.payload : JSON.stringify(row.payload));
      }
      const horizon = watermark - OVERLAP_MS;
      for (const [id, at] of seen) if (at < horizon) seen.delete(id);
    } catch (err) {
      log.warn({ err }, 'poll failed; will retry');
    }
  };

  const loop = async (): Promise<void> => {
    await poll();
    if (!closed && handlers.size) {
      pollTimer = setTimeout(() => void loop(), POLL_INTERVAL_MS);
      pollTimer.unref();
    } else {
      pollTimer = null;
    }
  };

  const cleanup = async (): Promise<void> => {
    if (closed) return;
    try {
      await getPool().query(
        'DELETE FROM events WHERE created_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? HOUR)',
        [RETENTION_HOURS],
      );
    } catch (err) {
      log.warn({ err }, 'cleanup failed; will retry');
    }
    if (!closed && handlers.size) {
      cleanupTimer = setTimeout(() => void cleanup(), CLEANUP_INTERVAL_MS);
      cleanupTimer.unref();
    } else {
      cleanupTimer = null;
    }
  };

  return {
    async publish(topic, payload) {
      if (closed) throw new Error('event bus closed');
      await getPool().query(
        'INSERT INTO events (id, topic, payload, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))',
        [newId(), topic.slice(0, 120), payload],
      );
    },
    onMessage(handler) {
      handlers.add(handler);
      if (!closed && !pollTimer) {
        // Immediately, so the priming read happens as close to the subscription as possible.
        pollTimer = setTimeout(() => void loop(), 0);
        pollTimer.unref();
      }
      if (!closed && !cleanupTimer) {
        cleanupTimer = setTimeout(() => void cleanup(), CLEANUP_INTERVAL_MS);
        cleanupTimer.unref();
      }
      return () => {
        handlers.delete(handler);
      };
    },
    async close() {
      closed = true;
      if (pollTimer) clearTimeout(pollTimer);
      if (cleanupTimer) clearTimeout(cleanupTimer);
      pollTimer = cleanupTimer = null;
      handlers.clear();
      if (pool) {
        try {
          await pool.end();
        } catch (err) {
          log.warn({ err }, 'error closing the event bus pool');
        }
        pool = null;
      }
    },
  };
}
