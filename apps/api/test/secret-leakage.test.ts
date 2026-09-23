/**
 * Security review item 6 (§14.4, §14): canary-value leakage scan. `logging/redact.ts` masks
 * secrets by matching property *names* — a secret embedded as a substring under an unrelated key
 * (MFA's `uri`, which is `otpauth://...?secret=<raw>`) would slip through name-based masking
 * undetected. These tests capture every response body issued during each flow and assert the
 * canary secret appears nowhere but its one legitimate reveal, and never in a log line.
 */
import * as OTPAuth from 'otpauth';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { aad, encrypt, envKeyProvider } from '@mjolnir/crypto';
import { newId } from '@mjolnir/db';

import { startTestApp, TEST_KEY, type TestApp } from './support/app.js';
import { asOwner, call, stepUp, type Agent, type CallOptions } from './support/auth.js';
import { TOTP_PERIOD_SECONDS } from '../src/modules/auth/mfa.js';
import { insertChannel } from '../src/modules/integrations/repository.js';

function totpCode(manualKey: string): string {
  return new OTPAuth.TOTP({
    digits: 6,
    period: TOTP_PERIOD_SECONDS,
    secret: OTPAuth.Secret.fromBase32(manualKey.replace(/\s+/g, '')),
  }).generate();
}

interface Captured {
  url: string;
  body: string;
}

/** Wraps `call`, recording every response body so leakage can be scanned after the fact. */
function tracker(t: TestApp) {
  const captured: Captured[] = [];
  return {
    captured,
    async call(agent: Agent, options: CallOptions) {
      const res = await call(t, agent, options);
      captured.push({ url: options.url, body: res.body });
      return res;
    },
  };
}

/** `canary` must appear only at `exempt` indexes of `captured`, and never in a log line. */
function assertNeverLeaked(
  t: TestApp,
  captured: Captured[],
  canary: string,
  exempt: number[],
): void {
  captured.forEach((entry, index) => {
    if (exempt.includes(index)) return;
    expect(entry.body).not.toContain(canary);
  });
  expect(t.logs.raw.join('\n')).not.toContain(canary);
}

describe('secret leakage (canary values, §14)', () => {
  let t: TestApp;
  let owner: Agent;

  beforeAll(async () => {
    t = await startTestApp();
    owner = await asOwner(t);
  }, 180_000);

  afterAll(async () => {
    await t.close();
  });

  it('never leaks a created API key outside its one creation response', async () => {
    // Step-up regenerates the session (§14.2), which would invalidate the shared `owner` cookie
    // for later tests — reauth a fresh login instead, as `settings.test.ts` does.
    const stepped = await stepUp(t, await asOwner(t), t.owner.password);
    const tr = tracker(t);
    const created = await tr.call(stepped, {
      method: 'POST',
      url: '/v1/api-keys',
      payload: { name: 'leak-canary', scopes: ['settings.read'] },
    });
    expect(created.statusCode).toBe(201);
    const revealIndex = tr.captured.length - 1;
    const { id, key } = created.json() as { id: string; key: string };
    expect(key).toMatch(/^mj_admin_[A-Za-z0-9]{32}$/);

    await tr.call(stepped, { url: '/v1/api-keys' });
    await tr.call(stepped, { url: '/v1/audit?action=apikeys.create' });
    await tr.call(stepped, { method: 'DELETE', url: `/v1/api-keys/${id}` });
    await tr.call(stepped, { url: '/v1/audit?action=apikeys.revoke' });

    assertNeverLeaked(t, tr.captured, key, [revealIndex]);
  });

  it('never leaks a TOTP secret or recovery codes outside their one reveal each', async () => {
    const tr = tracker(t);
    const enrol = await tr.call(owner, {
      method: 'POST',
      url: '/auth/mfa/methods',
      payload: { type: 'totp' },
    });
    expect(enrol.statusCode).toBe(200);
    const totpRevealIndex = tr.captured.length - 1;
    const { method, totp } = enrol.json() as {
      method: { id: string };
      totp: { uri: string; manualKey: string };
    };
    // The raw base32 secret is embedded in `uri` under a field name redact.ts doesn't match
    // (`uri`, not `secret`); `manualKey` is the same characters with spaces inserted every 4, so
    // it never appears as one contiguous substring anywhere outside this reveal.
    const secret = totp.manualKey.replace(/\s+/g, '');
    expect(totp.uri).toContain(secret);

    const verify = await tr.call(owner, {
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { methodId: method.id, code: totpCode(totp.manualKey) },
    });
    expect(verify.statusCode).toBe(200);
    const recoveryRevealIndex = tr.captured.length - 1;
    const { recoveryCodes } = verify.json() as { recoveryCodes: string[] };
    expect(recoveryCodes).toHaveLength(10);

    await tr.call(owner, { url: '/auth/mfa/methods' });
    await tr.call(owner, { url: '/auth/me' });
    await tr.call(owner, { url: '/v1/audit?action=auth.mfa.enroll' });

    assertNeverLeaked(t, tr.captured, secret, [totpRevealIndex]);
    for (const code of recoveryCodes) {
      assertNeverLeaked(t, tr.captured, code, [recoveryRevealIndex]);
    }
  });

  it('never leaks an OAuth channel access token through any channel response', async () => {
    const tenant = await t.data.tenants.resolve({ slug: 'admin' });
    if (!tenant) throw new Error('admin tenant missing');
    const db = await t.data.tenants.routerFor(tenant);
    const channelId = newId();
    const canary = `canary-oauth-token-${newId()}`;
    const keys = envKeyProvider(new Map([['k1', TEST_KEY]]), 'k1');
    const accessTokenEnc = encrypt(keys, canary, aad('channels', 'access_token_enc', channelId));
    await insertChannel(db.write, {
      id: channelId,
      type: 'whatsapp',
      externalId: `wa-${channelId}`,
      externalPlatformId: `waba-${channelId}`,
      name: 'Leak canary channel',
      picture: null,
      accessTokenEnc,
      status: 'active',
      mfaSender: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const tr = tracker(t);
    await tr.call(owner, { url: '/v1/channels' });
    await tr.call(owner, { url: `/v1/channels/${channelId}` });
    await tr.call(owner, { url: '/v1/audit' });

    // Unlike API keys and MFA secrets, no endpoint ever reveals this one — nothing is exempt.
    assertNeverLeaked(t, tr.captured, canary, []);
  });
});
