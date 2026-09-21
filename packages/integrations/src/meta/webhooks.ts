/**
 * Meta webhook verifier (spec §13.4, §14.8)
 *
 * - Verifies X-Hub-Signature-256 using HMAC-SHA256
 * - Verifies challenge string (hub.challenge parameter)
 * - Uses timingSafeEqual for signature comparison
 */

import { createHmac, timingSafeEqual } from 'crypto';

import type { WebhookVerifier } from '../core/index.js';

export interface MetaWebhookVerifierConfig {
  verifyToken: string;
  appSecret: string;
}

/**
 * Meta webhook verifier.
 * Verifies both the subscription challenge and inbound webhook signatures.
 */
export class MetaWebhookVerifier implements WebhookVerifier {
  private config: MetaWebhookVerifierConfig;

  constructor(config: MetaWebhookVerifierConfig) {
    this.config = config;
  }

  /**
   * Verifies and returns the challenge string from a GET request during subscription setup.
   * Returns null if verification fails (token mismatch).
   */
  verifyChallenge(query: Record<string, string | string[] | undefined>): string | null {
    const mode = query['hub.mode'] as string | undefined;
    const token = query['hub.verify_token'] as string | undefined;
    const challenge = query['hub.challenge'] as string | undefined;

    if (mode !== 'subscribe' || !token || !challenge) {
      return null;
    }

    // Constant-time comparison (check length first to avoid RangeError)
    const tokenBuf = Buffer.from(token);
    const expectedBuf = Buffer.from(this.config.verifyToken);
    if (tokenBuf.length !== expectedBuf.length) {
      return null;
    }

    if (timingSafeEqual(tokenBuf, expectedBuf)) {
      return challenge;
    }

    return null;
  }

  /**
   * Verifies the X-Hub-Signature-256 header against the raw request body.
   * Signature format: "sha256=<hex>"
   */
  verifySignature(rawBody: Buffer | string, signatureHeader: string): boolean {
    if (!signatureHeader) return false;

    const body = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf-8') : rawBody;
    const signature = createHmac('sha256', this.config.appSecret).update(body).digest('hex');

    // Parse the header: "sha256=..."
    const [algorithm, providedSignature] = signatureHeader.split('=');

    if (algorithm !== 'sha256' || !providedSignature) {
      return false;
    }

    // Constant-time comparison
    try {
      return timingSafeEqual(Buffer.from(signature), Buffer.from(providedSignature));
    } catch {
      return false;
    }
  }
}
