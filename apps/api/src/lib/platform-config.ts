/**
 * Live platform configuration (spec §5.3 "Moved to platform settings", §11.4).
 *
 * Keys such as `SMTP_HOST` or `AI_ENABLED` used to come from `mjolnir.config`; they are platform
 * settings now (`RUNTIME_SETTINGS` in `@mjolnir/schemas`). To keep every consumer reading
 * `config.<KEY>`, `attachPlatformConfig` turns those properties of the process configuration into
 * getters over a snapshot of the system database's settings: loaded before the server is built,
 * refreshed every 60 s and at once on `platform:settings` (the bus carries it to every process).
 *
 * Precedence of a value: stored row in the system database > the value the configuration object
 * was built with (the registry default in production; tests pass explicit values) > default.
 * A consumer that must not cache a value at boot reads `config.<KEY>` at the time of use.
 */
import type { Logger } from 'pino';

import type { MjolnirConfig } from '@mjolnir/config';
import type { KeyProvider } from '@mjolnir/crypto';
import type { Db } from '@mjolnir/db';
import { RUNTIME_SETTINGS } from '@mjolnir/schemas';

import { appEvents } from './events.js';
import { readAllSettings } from './settings.js';

export const PLATFORM_CONFIG_REFRESH_MS = 60_000;

const BY_SETTING = new Map(RUNTIME_SETTINGS.map((spec) => [spec.key, spec]));

/** Marker so a configuration object is only turned live once. */
const LIVE = Symbol.for('mjolnir.platformConfig');

interface LiveState {
  base: Record<string, unknown>;
  stored: Map<string, unknown>;
}

function stateOf(config: MjolnirConfig): LiveState | undefined {
  return (config as unknown as Record<symbol, LiveState | undefined>)[LIVE];
}

/**
 * Replaces the runtime keys of `config` with getters (idempotent). Setting a property writes the
 * base value, which only shows while no row is stored — tests use it to flip a flag.
 */
export function makeConfigLive(config: MjolnirConfig): MjolnirConfig {
  if (stateOf(config)) return config;
  const target = config as unknown as Record<string, unknown>;
  const state: LiveState = { base: {}, stored: new Map() };
  for (const spec of RUNTIME_SETTINGS) {
    state.base[spec.envKey] = spec.envKey in target ? target[spec.envKey] : spec.default;
    Object.defineProperty(target, spec.envKey, {
      enumerable: true,
      configurable: true,
      get: () =>
        state.stored.has(spec.envKey) ? state.stored.get(spec.envKey) : state.base[spec.envKey],
      set: (value: unknown) => {
        state.base[spec.envKey] = value;
      },
    });
  }
  Object.defineProperty(target, LIVE, { value: state, enumerable: false });
  return config;
}

/** Reloads the snapshot of `config` from the platform settings of the system database. */
export async function refreshPlatformConfig(
  config: MjolnirConfig,
  db: Db,
  keys: KeyProvider | null,
): Promise<void> {
  const state = stateOf(makeConfigLive(config));
  if (!state) return;
  const rows = await readAllSettings(db, keys);
  const next = new Map<string, unknown>();
  for (const [key, row] of rows) {
    const spec = BY_SETTING.get(key);
    if (spec) next.set(spec.envKey, row.value);
  }
  state.stored = next;
}

export interface PlatformConfigOptions {
  config: MjolnirConfig;
  db: Db;
  keys: KeyProvider | null;
  log: Logger;
}

/**
 * Loads the snapshot once (awaited, so the server is built with the stored values) and keeps it
 * fresh; returns a function that stops the refresh.
 */
export async function startPlatformConfig(options: PlatformConfigOptions): Promise<() => void> {
  const { config, db, keys, log } = options;
  makeConfigLive(config);
  await refreshPlatformConfig(config, db, keys);
  const refresh = () => {
    refreshPlatformConfig(config, db, keys).catch((error: unknown) => {
      log.warn({ err: error }, 'platform configuration refresh failed');
    });
  };
  const timer = setInterval(refresh, PLATFORM_CONFIG_REFRESH_MS);
  timer.unref();
  const off = appEvents.on('platform:settings', ({ key }) => {
    if (BY_SETTING.has(key)) refresh();
  });
  return () => {
    clearInterval(timer);
    off();
  };
}
