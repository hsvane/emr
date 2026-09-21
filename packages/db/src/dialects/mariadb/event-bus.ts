/**
 * Polling EventBus for MariaDB (spec §12.1). This mirrors the Postgres NOTIFY implementation
 * in `dialects/postgres/notify.ts` but uses polling over a database table instead of LISTEN/NOTIFY.
 *
 * Events are written to an `events` table and polled every 1 second. The cursor tracks the last
 * seen event id to avoid reprocessing. Old events are cleaned up periodically.
 *
 * To be used with the EventBus abstraction in `apps/api/src/stores/event-bus.ts`.
 */
import mysql from 'mysql2/promise';
import type { Logger } from 'pino';

const POLL_INTERVAL_MS = 1_000; // Poll every 1 second
const CLEANUP_INTERVAL_MS = 60_000; // Cleanup every 60 seconds
const RETENTION_HOURS = 24; // Keep events for 24 hours

export interface MysqlEventBusOptions {
  url: string;
  service: string;
  log: Logger;
}

export interface MysqlEventBus {
  /** Publishes an event payload to the table. */
  publish(payload: string): Promise<void>;
  /** Called for every payload received; returns the unsubscribe function. */
  onMessage(handler: (payload: string) => void): () => void;
  close(): Promise<void>;
}

export function createMysqlEventBus(options: MysqlEventBusOptions): MysqlEventBus {
  const log = options.log.child({ component: 'mysql-event-bus' });
  const handlers = new Set<(payload: string) => void>();

  // Parse DSN
  const url = new URL(options.url);
  const host = url.hostname;
  const port = url.port ? parseInt(url.port, 10) : 3306;
  const user = decodeURIComponent(url.username || 'root');
  const password = decodeURIComponent(url.password || '');
  const database = url.pathname.slice(1) || '';

  let connection: mysql.Connection | null = null;
  let closed = false;
  let pollTimer: NodeJS.Timeout | null = null;
  let cleanupTimer: NodeJS.Timeout | null = null;
  let lastEventId = 0;
  let isConnecting = false;

  const ensureTable = async (conn: mysql.Connection): Promise<void> => {
    await conn.query(`
      CREATE TABLE IF NOT EXISTS events (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        payload LONGTEXT NOT NULL,
        created_at DATETIME(3) NOT NULL DEFAULT UTC_TIMESTAMP(3),
        INDEX idx_created (created_at)
      )
    `);
  };

  const connect = async (): Promise<mysql.Connection> => {
    if (connection) return connection;
    if (isConnecting) {
      // Wait for ongoing connection attempt
      return new Promise<mysql.Connection>((resolve, reject) => {
        const check = () => {
          if (connection) resolve(connection);
          else if (closed) reject(new Error('closed'));
          else setTimeout(check, 50);
        };
        check();
      });
    }

    isConnecting = true;
    try {
      const conn = await mysql.createConnection({
        host,
        port,
        user,
        password,
        database,
        timezone: 'Z',
      });
      await ensureTable(conn);
      connection = conn;
      return conn;
    } catch (err) {
      log.error({ err }, 'failed to connect to database for event bus');
      throw err;
    } finally {
      isConnecting = false;
    }
  };

  const startPolling = async (): Promise<void> => {
    if (closed || pollTimer) return;

    const poll = async (): Promise<void> => {
      if (closed || !handlers.size) return;

      try {
        const conn = await connect();
        const [rows] = await conn.query<mysql.RowDataPacket[]>(
          'SELECT id, payload FROM events WHERE id > ? ORDER BY id LIMIT 100',
          [lastEventId],
        );

        for (const row of rows as unknown as { id: number; payload: string }[]) {
          lastEventId = row.id;
          for (const handler of handlers) {
            try {
              handler(row.payload);
            } catch (err) {
              log.error({ err }, 'event handler failed');
            }
          }
        }
      } catch (err) {
        log.warn({ err }, 'poll failed; will retry');
      }

      if (!closed) {
        pollTimer = setTimeout(poll, POLL_INTERVAL_MS);
        pollTimer.unref();
      }
    };

    pollTimer = setTimeout(poll, POLL_INTERVAL_MS);
    pollTimer.unref();
  };

  const startCleanup = async (): Promise<void> => {
    if (closed || cleanupTimer) return;

    const cleanup = async (): Promise<void> => {
      if (closed) return;

      try {
        const conn = await connect();
        await conn.query(
          'DELETE FROM events WHERE created_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? HOUR)',
          [RETENTION_HOURS],
        );
      } catch (err) {
        log.warn({ err }, 'cleanup failed; will retry');
      }

      if (!closed) {
        cleanupTimer = setTimeout(cleanup, CLEANUP_INTERVAL_MS);
        cleanupTimer.unref();
      }
    };

    cleanupTimer = setTimeout(cleanup, CLEANUP_INTERVAL_MS);
    cleanupTimer.unref();
  };

  return {
    async publish(payload) {
      try {
        const conn = await connect();
        await conn.query('INSERT INTO events (payload) VALUES (?)', [payload]);
      } catch (err) {
        log.error({ err }, 'failed to publish event');
        throw err;
      }
    },
    onMessage(handler) {
      const wasEmpty = handlers.size === 0;
      handlers.add(handler);
      if (wasEmpty && !closed) {
        void startPolling();
        void startCleanup();
      }
      return () => {
        handlers.delete(handler);
      };
    },
    async close() {
      closed = true;
      if (pollTimer) clearTimeout(pollTimer);
      if (cleanupTimer) clearTimeout(cleanupTimer);
      if (connection) {
        try {
          await connection.end();
        } catch (err) {
          log.warn({ err }, 'error closing connection');
        }
      }
    },
  };
}
