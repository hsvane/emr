/**
 * Out-of-band OTP delivery for the `whatsapp` method (spec §9.4). The WhatsApp sender arrives
 * with the Meta integrations of Stage 7; until then the only implementation reports that it is
 * not configured and the API answers 409 `mfa_sender_unavailable`.
 */
export class MfaSenderNotConfiguredError extends Error {
  override readonly name = 'MfaSenderNotConfiguredError';
  constructor() {
    super('no MFA sender is configured');
  }
}

export interface MfaSender {
  /** `true` when `send` can deliver; the panel hides the method otherwise. */
  readonly configured: boolean;
  send(destination: string, code: string, locale: string): Promise<void>;
}

export function notConfiguredMfaSender(): MfaSender {
  return {
    configured: false,
    async send() {
      throw new MfaSenderNotConfiguredError();
    },
  };
}
