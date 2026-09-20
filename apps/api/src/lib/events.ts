/**
 * In-process typed events. Stage 5 replaces this with the `EventBus` store
 * (spec §12.1) so that every process sees `platform:settings`; until then the
 * API and the worker each refresh their own snapshot within 60 s (§11.4).
 */
export interface AppEvents {
  'platform:settings': { key: string };
  'tenant:settings': { tenantId: string; key: string };
}

type Listener<T> = (payload: T) => void;

export class TypedEmitter {
  private readonly listeners = new Map<keyof AppEvents, Set<Listener<never>>>();

  on<K extends keyof AppEvents>(topic: K, listener: Listener<AppEvents[K]>): () => void {
    const set = this.listeners.get(topic) ?? new Set();
    set.add(listener as Listener<never>);
    this.listeners.set(topic, set);
    return () => {
      set.delete(listener as Listener<never>);
    };
  }

  emit<K extends keyof AppEvents>(topic: K, payload: AppEvents[K]): void {
    for (const listener of this.listeners.get(topic) ?? []) {
      (listener as Listener<AppEvents[K]>)(payload);
    }
  }
}

export const appEvents = new TypedEmitter();
