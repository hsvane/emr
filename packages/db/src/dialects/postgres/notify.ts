/**
 * `LISTEN` / `NOTIFY` transport for the Postgres `EventBus` (spec §12.1). One dedicated
 * connection listens on a single channel; publishers call `pg_notify` on any connection. The
 * payload limit of `NOTIFY` (8000 bytes) bounds event payloads, which carry ids, never data.
 */
import pg from 'pg';
import type { Logger } from 'pino';

const CHANNEL = 'mjolnir_events';
const RECONNECT_DELAY_MS = 2_000;

export interface PgNotifierOptions {
  url: string;
  ssl: boolean;
  service: string;
  log: Logger;
}

export interface PgNotifier {
  /** Sends `payload` (already serialized) to every listening process, this one included. */
  notify(payload: string): Promise<void>;
  /** Called for every payload received; returns the unsubscribe function. */
  onMessage(handler: (payload: string) => void): () => void;
  close(): Promise<void>;
}

export function createPgNotifier(options: PgNotifierOptions): PgNotifier {
  const log = options.log.child({ component: 'pg-notify' });
  const handlers = new Set<(payload: string) => void>();
  let listener: pg.Client | null = null;
  let publisher: pg.Client | null = null;
  let closed = false;
  let reconnectTimer: NodeJS.Timeout | null = null;

  const clientOptions = {
    connectionString: options.url,
    ssl: options.ssl ? { rejectUnauthorized: true } : false,
    application_name: `mjolnir-${options.service}-events`,
  };

  const scheduleReconnect = () => {
    if (closed || reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      void connectListener();
    }, RECONNECT_DELAY_MS);
    reconnectTimer.unref();
  };

  const connectListener = async (): Promise<void> => {
    if (closed || listener) return;
    const client = new pg.Client(clientOptions);
    client.on('notification', (message) => {
      if (message.channel !== CHANNEL || message.payload === undefined) return;
      for (const handler of handlers) {
        try {
          handler(message.payload);
        } catch (err) {
          log.error({ err }, 'event handler failed');
        }
      }
    });
    client.on('error', (err) => {
      log.warn({ err }, 'listen connection failed; reconnecting');
      listener = null;
      client.end().catch(() => undefined);
      scheduleReconnect();
    });
    client.on('end', () => {
      if (listener === client) {
        listener = null;
        scheduleReconnect();
      }
    });
    try {
      await client.connect();
      await client.query(`listen ${CHANNEL}`);
      listener = client;
    } catch (err) {
      log.warn({ err }, 'listen connection could not be opened; retrying');
      client.end().catch(() => undefined);
      scheduleReconnect();
    }
  };

  const publisherClient = async (): Promise<pg.Client> => {
    if (publisher) return publisher;
    const client = new pg.Client(clientOptions);
    client.on('error', () => {
      if (publisher === client) publisher = null;
      client.end().catch(() => undefined);
    });
    await client.connect();
    publisher = client;
    return client;
  };

  return {
    async notify(payload) {
      const client = await publisherClient();
      await client.query('select pg_notify($1, $2)', [CHANNEL, payload]);
    },
    onMessage(handler) {
      handlers.add(handler);
      if (!listener && !closed) void connectListener();
      return () => {
        handlers.delete(handler);
      };
    },
    async close() {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      const open = [listener, publisher].filter((c): c is pg.Client => c !== null);
      listener = null;
      publisher = null;
      await Promise.all(open.map((c) => c.end().catch(() => undefined)));
    },
  };
}
