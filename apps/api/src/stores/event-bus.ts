/**
 * `EventBus` (spec §12.1): fan-out of small notifications between processes (settings
 * invalidation, SSE topics, cron/task progress). Delivery is at-most-once and best effort;
 * anything that must not be lost is a job. The in-memory bus serves a single process, the
 * `sql` backend rides on Postgres `NOTIFY` (`packages/db/src/dialects/postgres/notify.ts`)
 * for Postgres or polling (`packages/db/src/dialects/mariadb/event-bus.ts`) for MariaDB,
 * and the `redis` one on pub/sub.
 */
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';

import type { PgNotifier, MysqlEventBus } from '@mjolnir/db';

export type EventHandler = (payload: unknown, topic: string) => void;

export interface EventBus {
  publish(topic: string, payload: unknown): Promise<void>;
  /** `topic` may end with `*` to match a prefix (`tenant:<id>:*`). Returns the unsubscribe. */
  subscribe(topic: string, handler: EventHandler): () => void;
  close(): Promise<void>;
}

interface Subscription {
  topic: string;
  handler: EventHandler;
}

/** Local dispatch shared by every implementation: exact topics and `prefix*` patterns. */
function createDispatcher(log?: Logger) {
  const subscriptions = new Set<Subscription>();
  return {
    subscribe(topic: string, handler: EventHandler) {
      const subscription = { topic, handler };
      subscriptions.add(subscription);
      return () => {
        subscriptions.delete(subscription);
      };
    },
    dispatch(topic: string, payload: unknown) {
      for (const subscription of subscriptions) {
        const matches = subscription.topic.endsWith('*')
          ? topic.startsWith(subscription.topic.slice(0, -1))
          : subscription.topic === topic;
        if (!matches) continue;
        try {
          subscription.handler(payload, topic);
        } catch (error) {
          log?.error({ err: error, topic }, 'event handler failed');
        }
      }
    },
    clear() {
      subscriptions.clear();
    },
  };
}

export function createMemoryEventBus(log?: Logger): EventBus {
  const dispatcher = createDispatcher(log);
  return {
    async publish(topic, payload) {
      dispatcher.dispatch(topic, payload);
    },
    subscribe: dispatcher.subscribe,
    async close() {
      dispatcher.clear();
    },
  };
}

interface Envelope {
  topic: string;
  payload: unknown;
}

function parseEnvelope(raw: string, log: Logger): Envelope | null {
  try {
    const parsed = JSON.parse(raw) as Partial<Envelope>;
    if (typeof parsed.topic !== 'string') return null;
    return { topic: parsed.topic, payload: parsed.payload };
  } catch (error) {
    log.warn({ err: error }, 'event bus received an invalid message');
    return null;
  }
}

/** `sql` backend: one `NOTIFY` channel, JSON envelopes (payload limit 8000 bytes). */
export function createPostgresEventBus(notifier: PgNotifier, log: Logger): EventBus {
  const dispatcher = createDispatcher(log);
  const unsubscribe = notifier.onMessage((raw) => {
    const envelope = parseEnvelope(raw, log);
    if (envelope) dispatcher.dispatch(envelope.topic, envelope.payload);
  });
  return {
    async publish(topic, payload) {
      await notifier.notify(JSON.stringify({ topic, payload } satisfies Envelope));
    },
    subscribe: dispatcher.subscribe,
    async close() {
      unsubscribe();
      dispatcher.clear();
      await notifier.close();
    },
  };
}

/** `redis` backend: a dedicated subscriber connection on one channel. */
export function createRedisEventBus(redis: Redis, prefix: string, log: Logger): EventBus {
  const channel = `${prefix}:events`;
  const dispatcher = createDispatcher(log);
  const subscriber = redis.duplicate();
  subscriber.on('message', (_channel: string, raw: string) => {
    const envelope = parseEnvelope(raw, log);
    if (envelope) dispatcher.dispatch(envelope.topic, envelope.payload);
  });
  subscriber.on('error', (error: Error) => log.error({ err: error }, 'event bus subscriber error'));
  // duplicate() inherits the parent's `lazyConnect: true` + `enableOfflineQueue: false`: without
  // an explicit connect() first, subscribe() runs before the socket is ready and, with the
  // offline queue disabled, fails immediately instead of waiting ("Stream isn't writeable...").
  const ready = subscriber
    .connect()
    .then(() => subscriber.subscribe(channel))
    .then(
      () => undefined,
      (error: Error) => log.error({ err: error }, 'event bus subscribe failed'),
    );
  return {
    async publish(topic, payload) {
      await redis.publish(channel, JSON.stringify({ topic, payload } satisfies Envelope));
    },
    subscribe: dispatcher.subscribe,
    async close() {
      await ready;
      dispatcher.clear();
      subscriber.disconnect();
    },
  };
}

/** `sql` backend for MariaDB: wraps the polling event bus into the EventBus interface. */
export function createMysqlEventBusAdapter(mysqlBus: MysqlEventBus, log: Logger): EventBus {
  const dispatcher = createDispatcher(log);
  const unsubscribe = mysqlBus.onMessage((raw) => {
    const envelope = parseEnvelope(raw, log);
    if (envelope) dispatcher.dispatch(envelope.topic, envelope.payload);
  });
  return {
    async publish(topic, payload) {
      await mysqlBus.publish(topic, JSON.stringify({ topic, payload } satisfies Envelope));
    },
    subscribe: dispatcher.subscribe,
    async close() {
      unsubscribe();
      dispatcher.clear();
      await mysqlBus.close();
    },
  };
}
