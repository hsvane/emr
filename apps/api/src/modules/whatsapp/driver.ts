/**
 * WhatsApp transport seam (plan/18). Campaign logic (recipients, pacing, opt-out, the message
 * log) never talks to a socket: it calls the driver selected at boot. The Baileys driver (one
 * linked phone per sender, credentials encrypted in `emr_wa_senders.auth_state`, held by one
 * worker under a `LockProvider` lease) plugs in here; until a driver is installed every send
 * fails with `driver_unavailable` and the message log says so — nothing is silently dropped.
 */

export interface WaOutgoing {
  tenantId: string;
  senderId: string;
  /** E.164 as stored on the contact. */
  phone: string;
  body: string;
}

export interface WaDriver {
  readonly name: string;
  send(message: WaOutgoing): Promise<void>;
}

/** A send the driver can never perform (no transport configured); not retried. */
export class WaDriverUnavailable extends Error {
  readonly code = 'driver_unavailable';
  constructor() {
    super('no WhatsApp driver is installed in this process');
  }
}

const unavailable: WaDriver = {
  name: 'unavailable',
  async send() {
    throw new WaDriverUnavailable();
  },
};

let current: WaDriver = unavailable;

export function waDriver(): WaDriver {
  return current;
}

/** Installs the process-wide driver (worker boot, or a test double). */
export function setWaDriver(driver: WaDriver | null): void {
  current = driver ?? unavailable;
}
