/**
 * DbRouter (spec §7.3): one primary pool, an optional read replica, and the rules that pick
 * between them. `read` goes to the replica while it is healthy; `write` and `transaction` go to
 * the primary and make the rest of the request sticky to it (`forRequest()`), so read-after-write
 * never observes replication lag. An open transaction is tracked with `AsyncLocalStorage` so
 * that `write` inside `transaction(fn)` — which is how `ctx.audit()` joins a mutation — returns
 * the transaction itself.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

import type { Logger } from 'pino';

import { isConnectionError } from '../dialects/postgres/pool.js';
import type { Db, DbPool, PoolHealth } from '../types.js';

export type ReplicaStatus = 'ok' | 'degraded' | 'none';

export interface DbHealth {
  primary: PoolHealth;
  replica: PoolHealth | null;
}

/** The per-request (or per-job) view of the router, exposed as `ctx.db` (spec §6.4). */
export interface RequestDb {
  /** Replica when healthy and nothing has been written yet in this request; primary otherwise. */
  readonly read: Db;
  /** Primary, or the transaction opened by `transaction()` when called inside it. */
  readonly write: Db;
  /** Always the primary. Every use outside `write` needs a justifying comment (CLAUDE.md rule 4). */
  readonly primary: Db;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
}

export interface DbRouter extends RequestDb {
  forRequest(): RequestDb;
  replicaStatus(): ReplicaStatus;
  checkHealth(): Promise<DbHealth>;
  close(): Promise<void>;
}

export interface RouterOptions {
  primary: DbPool;
  replica?: DbPool | null;
  log: Logger;
  /** How often a degraded replica is probed; `0` disables the timer (tests call `checkHealth`). */
  recheckIntervalMs?: number;
}

const DEFAULT_RECHECK_MS = 30_000;

export function createDbRouter(options: RouterOptions): DbRouter {
  const { primary, log } = options;
  const replica = options.replica ?? null;
  const recheckMs = options.recheckIntervalMs ?? DEFAULT_RECHECK_MS;
  const txStorage = new AsyncLocalStorage<Db>();

  let degraded = false;
  let recheck: NodeJS.Timeout | null = null;

  const markDegraded = (err: unknown) => {
    if (degraded || !replica) return;
    degraded = true;
    log.warn({ err }, 'read replica unavailable; routing reads to the primary');
    scheduleRecheck();
  };

  const scheduleRecheck = () => {
    if (recheck || recheckMs <= 0 || !replica) return;
    recheck = setTimeout(() => {
      recheck = null;
      void checkHealth();
    }, recheckMs);
    recheck.unref();
  };

  const unsubscribe = replica
    ? replica.subscribe((event) => {
        if (event.error !== undefined && isConnectionError(event.error)) markDegraded(event.error);
      })
    : () => {};

  const readDb = (): Db => txStorage.getStore() ?? (replica && !degraded ? replica.db : primary.db);
  const writeDb = (): Db => txStorage.getStore() ?? primary.db;

  const transaction = <T>(fn: (tx: Db) => Promise<T>): Promise<T> => {
    const outer = txStorage.getStore();
    const runner = outer ?? primary.db;
    // A nested call becomes a savepoint on the enclosing transaction.
    return runner.transaction((tx) => txStorage.run(tx, () => fn(tx)));
  };

  const checkHealth = async (): Promise<DbHealth> => {
    const [primaryHealth, replicaHealth] = await Promise.all([
      primary.ping(),
      replica ? replica.ping() : Promise.resolve(null),
    ]);
    if (replica && replicaHealth) {
      if (replicaHealth.status === 'ok' && degraded) {
        degraded = false;
        log.info('read replica recovered; routing reads to it again');
      } else if (replicaHealth.status === 'fail') {
        markDegraded(replicaHealth.detail);
      }
    }
    return { primary: primaryHealth, replica: replicaHealth };
  };

  const forRequest = (): RequestDb => {
    let sticky = false;
    return {
      get read() {
        return sticky ? writeDb() : readDb();
      },
      get write() {
        sticky = true;
        return writeDb();
      },
      get primary() {
        sticky = true;
        return writeDb();
      },
      transaction(fn) {
        sticky = true;
        return transaction(fn);
      },
    };
  };

  return {
    get read() {
      return readDb();
    },
    get write() {
      return writeDb();
    },
    get primary() {
      return txStorage.getStore() ?? primary.db;
    },
    transaction,
    forRequest,
    replicaStatus: () => (replica ? (degraded ? 'degraded' : 'ok') : 'none'),
    checkHealth,
    async close() {
      unsubscribe();
      if (recheck) clearTimeout(recheck);
      await Promise.all([primary.close(), replica?.close()]);
    },
  };
}
