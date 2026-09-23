/**
 * crypto.rotate (spec §14.4): re-encrypts every secret still on a retired key — settings, MFA
 * secrets, channel tokens and tenant DSNs — across the system database and every tenant
 * database, then retires the old key once every tenant is covered.
 */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { aad, encrypt, envKeyProvider, isCurrent } from '@mjolnir/crypto';
import { newId } from '@mjolnir/db';
import { encryptionKeys } from '@mjolnir/db/schema/platform';
import { channels, mfaMethods, users } from '@mjolnir/db/schema/tenant';

import { startTestApp, TEST_KEY, type TestApp } from './support/app.js';
import { asOwner, call, stepUp, type Agent } from './support/auth.js';
import {
  definitionOf,
  encodeStoredValue,
  readSetting,
  upsertSetting,
} from '../src/lib/settings.js';
import { encryptTotpSecret } from '../src/modules/auth/mfa.js';
import { insertMfaMethod } from '../src/modules/auth/repository.js';
import { insertChannel } from '../src/modules/integrations/repository.js';

const NEW_KEY = Buffer.alloc(32, 9).toString('base64');
const oldKeys = envKeyProvider(new Map([['k1', TEST_KEY]]), 'k1');
const newKeys = envKeyProvider(
  new Map([
    ['k1', TEST_KEY],
    ['k2', NEW_KEY],
  ]),
  'k2',
);

describe('crypto.rotate', () => {
  let t: TestApp;
  let owner: Agent;
  let acmeId: string;

  beforeAll(async () => {
    t = await startTestApp({
      config: {
        TENANCY_MODE: 'multi',
        TENANCY_RESOLUTION: 'path',
        SECURITY_ENCRYPTION_KEYS: `k1:${TEST_KEY},k2:${NEW_KEY}`,
        SECURITY_ENCRYPTION_ACTIVE_KID: 'k2',
      },
      tenants: [{ slug: 'acme' }],
    });

    // System tenant: a secret setting and an MFA method, both still on the retired key k1.
    const passwordDef = definitionOf('email.smtp.password');
    await upsertSetting(
      t.data.system.write,
      passwordDef,
      encodeStoredValue(passwordDef, 'hunter2', oldKeys),
      null,
      new Date(),
    );
    const [ownerUser] = await t.data.system.read
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, t.owner.email.toLowerCase()))
      .limit(1);
    if (!ownerUser) throw new Error('seeded owner not found');
    const methodId = newId();
    await insertMfaMethod(t.data.system.write, {
      id: methodId,
      userId: ownerUser.id,
      type: 'totp',
      secretEnc: encryptTotpSecret(oldKeys, methodId, 'JBSWY3DPEHPK3PXP'),
      destination: null,
    });

    // acme tenant: a secret setting and a channel token, also still on k1; its dbUrlEnc (written
    // by the test harness itself) is on k1 too, so this tenant covers DSN, settings and channel
    // rotation all at once.
    const acme = await t.data.tenants.resolve({ slug: 'acme' });
    if (!acme) throw new Error('acme tenant not registered');
    acmeId = acme.id;
    const acmeRouter = await t.data.tenants.routerFor(acme);
    const credentialsDef = definitionOf('translation.provider_credentials');
    await upsertSetting(
      acmeRouter.write,
      credentialsDef,
      encodeStoredValue(credentialsDef, 'acme-secret', oldKeys),
      null,
      new Date(),
    );
    const channelId = newId();
    await insertChannel(acmeRouter.write, {
      id: channelId,
      type: 'whatsapp',
      externalId: 'acme-phone-id',
      externalPlatformId: 'acme-waba-id',
      name: 'Acme WhatsApp',
      picture: null,
      accessTokenEnc: encrypt(
        oldKeys,
        'acme-access-token',
        aad('channels', 'access_token_enc', channelId),
      ),
      status: 'active',
      mfaSender: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // The seeded owner holds tenant permissions only; crypto.rotate needs `platform.settings.write`,
    // which is `platform_admin`-only (see settings.test.ts for the same convention).
    const bootstrap = await asOwner(t);
    const me = (await call(t, bootstrap, { url: '/auth/me' })).json() as { user: { id: string } };
    const granted = await call(t, bootstrap, {
      method: 'PATCH',
      url: `/v1/users/${me.user.id}`,
      payload: { roles: ['owner', 'platform_admin'] },
    });
    if (granted.statusCode !== 200) throw new Error(`grant failed: ${granted.body}`);

    owner = await stepUp(t, await asOwner(t), t.owner.password);
  });

  afterAll(async () => {
    await t.close();
  });

  it('needs step-up', async () => {
    const fresh = await asOwner(t);
    const res = await call(t, fresh, {
      method: 'POST',
      url: '/v1/tasks',
      payload: { taskKey: 'crypto.rotate', params: {} },
    });
    expect(res.statusCode).toBe(403);
    expect((res.json() as { code: string }).code).toBe('step_up_required');
  });

  it('refuses to run outside the system tenant', async () => {
    const acmeOwner = await stepUp(t, await asOwner(t, 'acme'), t.owners.acme?.password ?? '');
    const res = await call(t, acmeOwner, {
      method: 'POST',
      url: '/v1/tasks',
      payload: { taskKey: 'crypto.rotate', params: {} },
    });
    expect(res.statusCode).toBe(403);
  });

  it('re-encrypts every secret on the retired key and retires it', async () => {
    const enqueued = await call(t, owner, {
      method: 'POST',
      url: '/v1/tasks',
      payload: { taskKey: 'crypto.rotate', params: {} },
    });
    expect(enqueued.statusCode).toBe(202);
    const task = enqueued.json() as { id: string };

    const done = await call(t, owner, { url: `/v1/tasks/${task.id}` });
    expect(done.statusCode).toBe(200);
    const body = done.json() as {
      status: string;
      result: {
        dsnRotated: number;
        systemTenant: { settings: number; mfaMethods: number; channels: number };
        tenants: Record<string, { settings: number; mfaMethods: number; channels: number }>;
        retiredKids: string[];
        uncoveredTenantIds: string[];
      };
    };
    expect(body.status).toBe('succeeded');
    expect(body.result.dsnRotated).toBeGreaterThanOrEqual(1);
    expect(body.result.systemTenant).toMatchObject({ settings: 1, mfaMethods: 1, channels: 0 });
    expect(body.result.tenants[acmeId]).toMatchObject({ settings: 1, mfaMethods: 0, channels: 1 });
    expect(body.result.uncoveredTenantIds).toEqual([]);
    expect(body.result.retiredKids).toEqual(['k1']);

    // The plaintext survived and every stored value now decrypts as current under k2.
    expect(await readSetting(t.data.system.write, 'email.smtp.password', newKeys)).toBe('hunter2');
    const acme = await t.data.tenants.resolve({ slug: 'acme' });
    if (!acme) throw new Error('acme tenant not registered');
    const acmeRouter = await t.data.tenants.routerFor(acme);
    expect(await readSetting(acmeRouter.write, 'translation.provider_credentials', newKeys)).toBe(
      'acme-secret',
    );

    const [method] = await t.data.system.read
      .select({ secretEnc: mfaMethods.secretEnc })
      .from(mfaMethods)
      .limit(1);
    expect(method?.secretEnc).not.toBeNull();
    expect(isCurrent(newKeys, method?.secretEnc as string)).toBe(true);

    const [channel] = await acmeRouter.read
      .select({ accessTokenEnc: channels.accessTokenEnc })
      .from(channels);
    expect(channel).toBeDefined();
    expect(isCurrent(newKeys, channel?.accessTokenEnc as string)).toBe(true);

    const keyRows = await t.data.system.read
      .select({ kid: encryptionKeys.kid, retiredAt: encryptionKeys.retiredAt })
      .from(encryptionKeys);
    const k1 = keyRows.find((row) => row.kid === 'k1');
    const k2 = keyRows.find((row) => row.kid === 'k2');
    expect(k1?.retiredAt).not.toBeNull();
    expect(k2?.retiredAt).toBeNull();
  });

  it('is a no-op the second time (nothing left on the retired key)', async () => {
    const enqueued = await call(t, owner, {
      method: 'POST',
      url: '/v1/tasks',
      payload: { taskKey: 'crypto.rotate', params: {} },
    });
    const task = enqueued.json() as { id: string };
    const done = await call(t, owner, { url: `/v1/tasks/${task.id}` });
    const body = done.json() as {
      status: string;
      result: {
        dsnRotated: number;
        systemTenant: { settings: number; mfaMethods: number; channels: number };
      };
    };
    expect(body.status).toBe('succeeded');
    expect(body.result.dsnRotated).toBe(0);
    expect(body.result.systemTenant).toEqual({ settings: 0, mfaMethods: 0, channels: 0 });
  });
});
