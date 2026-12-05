/**
 * Sessions, login throttling, MFA, step-up, password reset, invitations, API keys and RBAC
 * (spec §9, §11.1) against an embedded Postgres. Only `Date` is faked, so the database and the
 * server keep their real timers while the tests move the clock forward for expiries and TOTP.
 */
import { eq } from 'drizzle-orm';
import * as OTPAuth from 'otpauth';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { settings } from '@mjolnir/db/schema/tenant';

import { duplicateKeys } from './helpers.js';
import { startTestApp, type TestApp } from './support/app.js';
import {
  anonymous,
  asOwner,
  bearer,
  call,
  codeIn,
  cookieOf,
  inviteAndAccept,
  linkIn,
  login,
  stepUp,
  type Agent,
} from './support/auth.js';
import { OTP_MAX_ATTEMPTS, TOTP_PERIOD_SECONDS } from '../src/modules/auth/mfa.js';
import { REQUESTED_WITH_HEADER, REQUESTED_WITH_VALUE } from '../src/plugins/security.js';

const STRONG = 'Correct-Horse-Battery-9';
const MINUTE = 60_000;

function advance(ms: number): void {
  vi.setSystemTime(Date.now() + ms);
}

function totpCode(manualKey: string, at = Date.now()): string {
  return new OTPAuth.TOTP({
    digits: 6,
    period: TOTP_PERIOD_SECONDS,
    secret: OTPAuth.Secret.fromBase32(manualKey.replace(/\s+/g, '')),
  }).generate({ timestamp: at });
}

async function roleId(t: TestApp, owner: Agent, key: string): Promise<string> {
  const res = await call(t, owner, { url: '/v1/roles' });
  const role = (res.json() as { id: string; key: string }[]).find((r) => r.key === key);
  if (!role) throw new Error(`role ${key} missing`);
  return role.id;
}

describe('auth (spec §9)', () => {
  let t: TestApp;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date());
    t = await startTestApp({
      config: {
        SECURITY_LOGIN_MAX_ATTEMPTS: 3,
        SECURITY_LOGIN_LOCK_MINUTES: 15,
        SECURITY_SESSION_IDLE_MINUTES: 60,
        SECURITY_SESSION_ABSOLUTE_HOURS: 12,
      },
    });
  }, 120_000);

  // Public routes are rate limited per IP and minute; each case starts in a fresh window.
  beforeEach(() => advance(MINUTE));

  afterAll(async () => {
    await t.close();
    vi.useRealTimers();
  });

  // --- login, cookies and session lifecycle ---------------------------------------------------

  it('logs in, sets a per-tenant cookie and describes the principal on /auth/me', async () => {
    const session = await login(t, t.owner);
    expect(session.response.json()).toMatchObject({ state: 'active' });
    expect(session.cookie).toMatch(/^sid_admin=/);
    const cookie = session.response.cookies.find((c) => c.name === 'sid_admin');
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });

    const me = await call(t, session, { url: '/auth/me' });
    expect(me.statusCode).toBe(200);
    const body = me.json();
    expect(body.user.email).toBe(t.owner.email);
    expect(body.roles).toEqual(['owner']);
    expect(body.permissions).toContain('users.write');
    expect(body.tenant.slug).toBe('admin');
    expect(body.session.state).toBe('active');
    expect(body.mfa.methods).toEqual([]);
    expect(JSON.stringify(body)).not.toContain('passwordHash');
  });

  it('rejects unknown emails and wrong passwords alike, then locks the subject', async () => {
    const attempt = (password: string) =>
      call(t, anonymous(), {
        method: 'POST',
        url: '/auth/login',
        payload: { email: t.owner.email, password },
        remoteAddress: '198.51.100.9',
      });
    const unknown = await call(t, anonymous(), {
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'nobody@example.test', password: 'whatever-123456' },
    });
    expect(unknown.statusCode).toBe(401);
    expect(unknown.json().code).toBe('invalid_credentials');

    const first = await attempt('wrong-password-1');
    const second = await attempt('wrong-password-2');
    const third = await attempt('wrong-password-3');
    expect([first.statusCode, second.statusCode, third.statusCode]).toEqual([401, 401, 401]);
    expect(third.headers['retry-after']).toMatch(/^\d+$/);

    const locked = await attempt(t.owner.password);
    expect(locked.statusCode).toBe(401);
    expect(locked.headers['retry-after']).toMatch(/^\d+$/);

    advance(16 * MINUTE);
    const after = await attempt(t.owner.password);
    expect(after.statusCode).toBe(200);
    const owner: Agent = { slug: 'admin', cookie: cookieOf(t, after, 'admin') };
    const audit = await call(t, owner, { url: '/v1/audit?action=auth.lockout' });
    expect(audit.json().items.length).toBeGreaterThan(0);
  });

  it('regenerates the session id at login and invalidates the previous cookie', async () => {
    const first = await login(t, t.owner);
    const second = await call(t, first, {
      method: 'POST',
      url: '/auth/login',
      payload: t.owner,
    });
    expect(second.statusCode).toBe(200);
    const replaced = cookieOf(t, second, 'admin');
    expect(replaced).not.toBe(first.cookie);
    expect((await call(t, first, { url: '/auth/me' })).statusCode).toBe(401);
    expect(
      (await call(t, { slug: 'admin', cookie: replaced }, { url: '/auth/me' })).statusCode,
    ).toBe(200);
  });

  it('never reuses an attacker-supplied cookie value (session fixation)', async () => {
    const planted = 'sid_admin=attacker-chosen-token-value';
    const res = await t.app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: {
        cookie: planted,
        'x-tenant': 'admin',
        [REQUESTED_WITH_HEADER]: REQUESTED_WITH_VALUE,
      },
      payload: t.owner,
    });
    expect(res.statusCode).toBe(200);
    const issued = cookieOf(t, res, 'admin');
    expect(issued).not.toBe(planted);
    expect(issued).not.toContain('attacker-chosen-token-value');
    // The planted value was never registered as a session, so it grants no access either.
    const asPlanted = await t.app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { cookie: planted, 'x-tenant': 'admin' },
    });
    expect(asPlanted.statusCode).toBe(401);
  });

  it('expires sessions after the idle window and after the absolute lifetime', async () => {
    const idle = await login(t, t.owner);
    advance(61 * MINUTE);
    expect((await call(t, idle, { url: '/auth/me' })).statusCode).toBe(401);

    const active = await login(t, t.owner);
    const start = Date.now();
    let status = 200;
    while (status === 200 && Date.now() - start < 13 * 60 * MINUTE) {
      advance(50 * MINUTE);
      status = (await call(t, active, { url: '/auth/me' })).statusCode;
      if (Date.now() - start < 12 * 60 * MINUTE) expect(status).toBe(200);
    }
    expect(status).toBe(401);
  });

  it('logs out, lists and revokes the user own sessions', async () => {
    const a = await login(t, t.owner);
    const b = await login(t, t.owner);
    const list = await call(t, a, { url: '/auth/sessions' });
    expect(list.statusCode).toBe(200);
    const sessions = list.json() as { id: string; current: boolean }[];
    expect(sessions.filter((s) => s.current)).toHaveLength(1);
    const other = sessions.find((s) => !s.current);
    expect(other).toBeDefined();

    const revoked = await call(t, a, { method: 'DELETE', url: `/auth/sessions/${other?.id}` });
    expect(revoked.statusCode).toBe(204);
    expect((await call(t, b, { url: '/auth/me' })).statusCode).toBe(401);

    const out = await call(t, a, { method: 'POST', url: '/auth/logout' });
    expect(out.statusCode).toBe(204);
    expect((await call(t, a, { url: '/auth/me' })).statusCode).toBe(401);
  });

  it('rejects state-changing requests without X-Requested-With and API keys in the query', async () => {
    const owner = await asOwner(t);
    const csrf = await t.app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: { cookie: owner.cookie, 'x-tenant': 'admin' },
    });
    expect(csrf.statusCode).toBe(403);
    expect(csrf.json().code).toBe('csrf_rejected');

    const inQuery = await call(t, owner, {
      url: `/v1/users?q=${'mj_admin_' + 'a'.repeat(32)}`,
    });
    expect(inQuery.statusCode).toBe(400);
  });

  // --- step-up and API keys -----------------------------------------------------------------

  it('requires a recent step-up for API key management and expires it after five minutes', async () => {
    const owner = await asOwner(t);
    const payload = { name: 'ci', scopes: ['users.read'] };
    const denied = await call(t, owner, { method: 'POST', url: '/v1/api-keys', payload });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().code).toBe('step_up_required');

    const badReauth = await call(t, owner, {
      method: 'POST',
      url: '/auth/reauth',
      payload: { password: 'not-the-password' },
    });
    expect(badReauth.statusCode).toBe(401);

    const stepped = await stepUp(t, owner, t.owner.password);
    const created = await call(t, stepped, { method: 'POST', url: '/v1/api-keys', payload });
    expect(created.statusCode).toBe(201);

    advance(6 * MINUTE);
    const expired = await call(t, stepped, { method: 'POST', url: '/v1/api-keys', payload });
    expect(expired.statusCode).toBe(403);
    expect(expired.json().code).toBe('step_up_required');
  });

  it('issues API keys with the tenant prefix, enforces their scopes and revokes them', async () => {
    const owner = await stepUp(t, await asOwner(t), t.owner.password);
    const tooMuch = await call(t, owner, {
      method: 'POST',
      url: '/v1/api-keys',
      payload: { name: 'bad', scopes: ['platform.tenants.read', 'nope'] },
    });
    expect(tooMuch.statusCode).toBe(422);
    expect(tooMuch.json().code).toBe('invalid_permission');

    const created = await call(t, owner, {
      method: 'POST',
      url: '/v1/api-keys',
      payload: { name: 'reader', scopes: ['users.read'] },
    });
    expect(created.statusCode).toBe(201);
    const { id, key, prefix } = created.json() as { id: string; key: string; prefix: string };
    expect(key).toMatch(/^mj_admin_[A-Za-z0-9]{32}$/);
    expect(key.split('_')[2]?.startsWith(prefix)).toBe(true);

    const listed = await call(t, owner, { url: '/v1/api-keys' });
    expect(JSON.stringify(listed.json())).not.toContain(key);

    const agent = bearer(key);
    const allowed = await call(t, agent, { url: '/v1/users' });
    expect(allowed.statusCode).toBe(200);
    const denied = await call(t, agent, {
      method: 'POST',
      url: '/v1/roles',
      payload: { key: 'x', name: 'x', permissions: [] },
    });
    expect(denied.statusCode).toBe(403);
    const noStepUp = await call(t, agent, { url: '/v1/api-keys' });
    expect(noStepUp.statusCode).toBe(403);

    const revoked = await call(t, owner, { method: 'DELETE', url: `/v1/api-keys/${id}` });
    expect(revoked.statusCode).toBe(204);
    expect((await call(t, agent, { url: '/v1/users' })).statusCode).toBe(401);
    const again = await call(t, owner, { method: 'DELETE', url: `/v1/api-keys/${id}` });
    expect(again.statusCode).toBe(409);

    const garbage = await call(t, bearer('mj_admin_' + 'x'.repeat(32)), { url: '/v1/users' });
    expect(garbage.statusCode).toBe(401);
  });

  // --- MFA ----------------------------------------------------------------------------------

  it('enrols TOTP, gates pending_mfa sessions, refuses replayed codes and accepts a recovery code once', async () => {
    const owner = await asOwner(t);
    const enrol = await call(t, owner, {
      method: 'POST',
      url: '/auth/mfa/methods',
      payload: { type: 'totp' },
    });
    expect(enrol.statusCode).toBe(200);
    const { method, totp } = enrol.json() as {
      method: { id: string; verifiedAt: string | null };
      totp: { uri: string; qrDataUrl: string; manualKey: string };
    };
    expect(method.verifiedAt).toBeNull();
    expect(totp.uri).toMatch(/^otpauth:\/\/totp\//);
    expect(totp.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(JSON.stringify(enrol.json())).not.toContain('secretEnc');

    const wrong = await call(t, owner, {
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { methodId: method.id, code: '000000' },
    });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().code).toBe('invalid_code');

    const verified = await call(t, owner, {
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { methodId: method.id, code: totpCode(totp.manualKey) },
    });
    expect(verified.statusCode).toBe(200);
    const { recoveryCodes } = verified.json() as { recoveryCodes: string[] };
    expect(recoveryCodes).toHaveLength(10);
    const verifiedAgent: Agent = { slug: 'admin', cookie: cookieOf(t, verified, 'admin') };
    const me = await call(t, verifiedAgent, { url: '/auth/me' });
    expect(me.json().mfa).toMatchObject({ hasRecoveryCodes: true });
    expect(me.json().mfa.methods).toHaveLength(1);

    // A new login now lands in `pending_mfa` and can reach only the MFA routes.
    const pending = await login(t, t.owner);
    expect(pending.response.json().state).toBe('pending_mfa');
    const blocked = await call(t, pending, { url: '/v1/users' });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe('mfa_required');
    expect((await call(t, pending, { url: '/auth/me' })).statusCode).toBe(200);
    expect((await call(t, pending, { url: '/auth/mfa/methods' })).statusCode).toBe(200);

    // The code accepted at enrolment belongs to a step already used: it cannot be replayed.
    const replay = await call(t, pending, {
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { methodId: method.id, code: totpCode(totp.manualKey) },
    });
    expect(replay.statusCode).toBe(401);

    advance(TOTP_PERIOD_SECONDS * 1000);
    const ok = await call(t, pending, {
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { methodId: method.id, code: totpCode(totp.manualKey) },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().state).toBe('active');
    const active: Agent = { slug: 'admin', cookie: cookieOf(t, ok, 'admin') };
    expect(active.cookie).not.toBe(pending.cookie);
    expect((await call(t, pending, { url: '/auth/me' })).statusCode).toBe(401);
    expect((await call(t, active, { url: '/v1/users' })).statusCode).toBe(200);

    // Recovery codes work once.
    const viaRecovery = await login(t, t.owner);
    const recovery = recoveryCodes[0] ?? '';
    const used = await call(t, viaRecovery, {
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { recoveryCode: recovery.toUpperCase() },
    });
    expect(used.statusCode).toBe(200);
    const reused = await call(t, await login(t, t.owner), {
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { recoveryCode: recovery },
    });
    expect(reused.statusCode).toBe(401);

    // Regenerating and removing need a fresh step-up; the verified session has one.
    const regenerated = await call(t, active, { method: 'POST', url: '/auth/mfa/recovery-codes' });
    expect(regenerated.statusCode).toBe(200);
    expect(regenerated.json().codes).toHaveLength(10);
    const removed = await call(t, active, {
      method: 'DELETE',
      url: `/auth/mfa/methods/${method.id}`,
    });
    expect(removed.statusCode).toBe(204);
    expect((await login(t, t.owner)).response.json().state).toBe('active');
  });

  it('delivers email codes, limits wrong attempts and consumes the challenge', async () => {
    const owner = await asOwner(t);
    t.mailer.sent.length = 0;
    const enrol = await call(t, owner, {
      method: 'POST',
      url: '/auth/mfa/methods',
      payload: { type: 'email' },
    });
    expect(enrol.statusCode).toBe(200);
    const { method, challenge } = enrol.json() as {
      method: { id: string; destination: string | null };
      challenge: { challengeId: string };
    };
    expect(challenge.challengeId).toBeTruthy();
    expect(method.destination).toMatch(/^.\*\*\*@/);
    expect(t.mailer.sent).toHaveLength(1);
    const code = codeIn(t.mailer.sent[0]?.text ?? '');

    for (let i = 0; i < OTP_MAX_ATTEMPTS; i += 1) {
      const wrong = await call(t, owner, {
        method: 'POST',
        url: '/auth/mfa/verify',
        payload: { methodId: method.id, code: '000000' },
      });
      expect(wrong.statusCode).toBe(401);
    }
    const consumed = await call(t, owner, {
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { methodId: method.id, code },
    });
    expect(consumed.statusCode).toBe(401);

    const again = await call(t, owner, {
      method: 'POST',
      url: '/auth/mfa/challenge',
      payload: { methodId: method.id },
    });
    expect(again.statusCode).toBe(200);
    const fresh = codeIn(t.mailer.sent.at(-1)?.text ?? '');
    const verified = await call(t, owner, {
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { methodId: method.id, code: fresh },
    });
    expect(verified.statusCode).toBe(200);
    const active: Agent = { slug: 'admin', cookie: cookieOf(t, verified, 'admin') };

    // Login now needs the email code; the challenge is sent on demand.
    const pending = await login(t, t.owner);
    expect(pending.response.json().state).toBe('pending_mfa');
    const sent = await call(t, pending, {
      method: 'POST',
      url: '/auth/mfa/challenge',
      payload: { methodId: method.id },
    });
    expect(sent.statusCode).toBe(200);
    const loginCode = codeIn(t.mailer.sent.at(-1)?.text ?? '');
    const done = await call(t, pending, {
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { methodId: method.id, code: loginCode },
    });
    expect(done.statusCode).toBe(200);

    const removed = await call(t, active, {
      method: 'DELETE',
      url: `/auth/mfa/methods/${method.id}`,
    });
    expect(removed.statusCode).toBe(204);
    const whatsapp = await call(t, active, {
      method: 'POST',
      url: '/auth/mfa/methods',
      payload: { type: 'whatsapp', destination: '+34600000000' },
    });
    expect(whatsapp.statusCode).toBe(409);
    expect(whatsapp.json().code).toBe('mfa_sender_unavailable');
  });

  // --- passwords ----------------------------------------------------------------------------

  it('resets the password through a signed link and revokes every session', async () => {
    const owner = await asOwner(t);
    t.mailer.sent.length = 0;
    const unknown = await call(t, anonymous(), {
      method: 'POST',
      url: '/auth/password/forgot',
      payload: { email: 'nobody@example.test' },
    });
    expect(unknown.statusCode).toBe(202);
    expect(t.mailer.sent).toHaveLength(0);

    const forgot = await call(t, anonymous(), {
      method: 'POST',
      url: '/auth/password/forgot',
      payload: { email: t.owner.email.toUpperCase() },
    });
    expect(forgot.statusCode).toBe(202);
    expect(t.mailer.sent).toHaveLength(1);
    const link = new URL(linkIn(t.mailer.sent[0]?.text ?? ''));
    expect(link.pathname).toBe('/reset-password');
    const token = link.searchParams.get('token') ?? '';

    const weak = await call(t, anonymous(), {
      method: 'POST',
      url: '/auth/password/reset',
      payload: { token, password: 'password12345' },
    });
    expect(weak.statusCode).toBe(422);
    expect(weak.json().code).toBe('password_policy');

    const reset = await call(t, anonymous(), {
      method: 'POST',
      url: '/auth/password/reset',
      payload: { token, password: STRONG },
    });
    expect(reset.statusCode).toBe(204);
    expect((await call(t, owner, { url: '/auth/me' })).statusCode).toBe(401);
    const reuse = await call(t, anonymous(), {
      method: 'POST',
      url: '/auth/password/reset',
      payload: { token, password: `${STRONG}-again` },
    });
    expect(reuse.statusCode).toBe(401);

    const fresh = await login(t, { email: t.owner.email, password: STRONG });
    const stepped = await stepUp(t, fresh, STRONG);
    const back = await call(t, stepped, {
      method: 'POST',
      url: '/auth/password/change',
      payload: { currentPassword: STRONG, newPassword: t.owner.password },
    });
    expect(back.statusCode).toBe(204);
    expect((await call(t, stepped, { url: '/auth/me' })).statusCode).toBe(200);
    expect((await login(t, t.owner)).response.statusCode).toBe(200);
  });

  it('rate limits the tightened /auth/* routes at 10/minute per IP (§12.4)', async () => {
    let last = 0;
    for (let i = 0; i < 12; i += 1) {
      const res = await call(t, anonymous(), {
        method: 'POST',
        url: '/auth/password/forgot',
        remoteAddress: '203.0.113.9',
        payload: { email: 'nobody@example.test' },
      });
      last = res.statusCode;
      if (last === 429) {
        expect(res.headers['retry-after']).toMatch(/^\d+$/);
        expect(res.json().code).toBe('rate_limited');
        break;
      }
      expect(last).toBe(202);
    }
    expect(last).toBe(429);

    // A different route under the same 10/minute override has its own IP-scoped counter.
    const reset = await call(t, anonymous(), {
      method: 'POST',
      url: '/auth/password/reset',
      remoteAddress: '203.0.113.9',
      payload: { token: 'not-a-real-token', password: STRONG },
    });
    expect(reset.statusCode).not.toBe(429);
  });

  it('updates the profile and rejects passwords that equal the email or are breached', async () => {
    const owner = await asOwner(t);
    const profile = await call(t, owner, {
      method: 'PATCH',
      url: '/auth/me',
      payload: { name: 'Root Owner', locale: 'es', timezone: 'Europe/Madrid' },
    });
    expect(profile.statusCode).toBe(200);
    expect(profile.json().user).toMatchObject({ name: 'Root Owner', locale: 'es' });
    const breached = await call(t, await stepUp(t, owner, t.owner.password), {
      method: 'POST',
      url: '/auth/password/change',
      payload: { currentPassword: t.owner.password, newPassword: 'password123456' },
    });
    expect(breached.statusCode).toBe(422);
    expect(breached.json().code).toBe('password_policy');
    await call(t, owner, { method: 'PATCH', url: '/auth/me', payload: { locale: 'en' } });
  });

  // --- invitations, users and roles ---------------------------------------------------------

  it('invites a user, accepts once and lists the account with its role', async () => {
    const owner = await asOwner(t);
    t.mailer.sent.length = 0;
    const viewer = await roleId(t, owner, 'viewer');
    const invited = await call(t, owner, {
      method: 'POST',
      url: '/v1/invitations',
      payload: { email: 'Ana@Example.test', roleId: viewer },
    });
    expect(invited.statusCode).toBe(201);
    expect(invited.json()).toMatchObject({ email: 'ana@example.test', acceptedAt: null });
    const duplicate = await call(t, owner, {
      method: 'POST',
      url: '/v1/invitations',
      payload: { email: 'ana@example.test', roleId: viewer },
    });
    expect(duplicate.statusCode).toBe(409);
    const link = new URL(linkIn(t.mailer.sent[0]?.text ?? ''));
    expect(link.pathname).toBe('/accept-invitation');
    const token = link.searchParams.get('token') ?? '';

    const inspected = await call(t, anonymous(), {
      method: 'POST',
      url: '/auth/invitations/inspect',
      payload: { token },
    });
    expect(inspected.statusCode).toBe(200);
    expect(inspected.json()).toEqual({ email: 'ana@example.test' });

    const accepted = await call(t, anonymous(), {
      method: 'POST',
      url: '/auth/invitations/accept',
      payload: { token, name: 'Ana', password: STRONG },
    });
    expect(accepted.statusCode).toBe(204);
    const twice = await call(t, anonymous(), {
      method: 'POST',
      url: '/auth/invitations/accept',
      payload: { token, name: 'Ana', password: STRONG },
    });
    expect(twice.statusCode).toBe(401);
    const reinspected = await call(t, anonymous(), {
      method: 'POST',
      url: '/auth/invitations/inspect',
      payload: { token },
    });
    expect(reinspected.statusCode).toBe(401);

    const ana = await login(t, { email: 'ana@example.test', password: STRONG });
    const me = await call(t, ana, { url: '/auth/me' });
    expect(me.json().roles).toEqual(['viewer']);
    expect((await call(t, ana, { url: '/v1/users' })).statusCode).toBe(200);
    expect((await call(t, ana, { url: '/v1/invitations' })).statusCode).toBe(200);
    const forbidden = await call(t, ana, {
      method: 'POST',
      url: '/v1/invitations',
      payload: { email: 'x@example.test', roleId: viewer },
    });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json().code).toBe('forbidden');

    const listed = await call(t, owner, { url: '/v1/users?q=ANA' });
    expect(listed.json().items).toEqual([
      expect.objectContaining({ email: 'ana@example.test', roles: ['viewer'], status: 'active' }),
    ]);

    const pending = await call(t, owner, {
      method: 'POST',
      url: '/v1/invitations',
      payload: { email: 'later@example.test', roleId: viewer },
    });
    const revoked = await call(t, owner, {
      method: 'DELETE',
      url: `/v1/invitations/${pending.json().id}`,
    });
    expect(revoked.statusCode).toBe(204);
    const list = await call(t, owner, { url: '/v1/invitations' });
    expect(list.json().map((i: { email: string }) => i.email)).not.toContain('later@example.test');
  });

  it('edits users, protects the last owner and revokes sessions when disabling', async () => {
    const owner = await asOwner(t);
    const me = (await call(t, owner, { url: '/auth/me' })).json();
    const bob = await inviteAndAccept(t, owner, { email: 'bob@example.test', roleKey: 'member' });

    const demote = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/users/${me.user.id}`,
      payload: { roles: ['viewer'] },
    });
    expect(demote.statusCode).toBe(409);
    expect(demote.json().code).toBe('last_owner');
    const selfDisable = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/users/${me.user.id}`,
      payload: { status: 'disabled' },
    });
    expect(selfDisable.statusCode).toBe(409);

    const unknownRole = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/users/${bob.id}`,
      payload: { roles: ['ghost'] },
    });
    expect(unknownRole.statusCode).toBe(422);

    const promoted = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/users/${bob.id}`,
      payload: { roles: ['admin'], name: 'Bob' },
    });
    expect(promoted.statusCode).toBe(200);
    expect(promoted.json()).toMatchObject({ name: 'Bob', roles: ['admin'] });
    const bobSession = await login(t, bob);
    expect((await call(t, bobSession, { url: '/auth/me' })).json().permissions).toContain(
      'users.write',
    );

    // A second browser: the admin sees both devices and can sign out just one of them.
    const bobEdge = await login(t, bob);
    const listed = await call(t, owner, { url: `/v1/users/${bob.id}/sessions` });
    expect(listed.statusCode).toBe(200);
    const devices = listed.json() as { id: string; current: boolean; lastSeenAt: string }[];
    expect(devices).toHaveLength(2);
    expect(devices.every((d) => !d.current)).toBe(true);
    const revoked = await call(t, owner, {
      method: 'DELETE',
      url: `/v1/users/${bob.id}/sessions/${devices[0]?.id ?? ''}`,
    });
    expect(revoked.statusCode).toBe(204);
    // Exactly one device was signed out; the other keeps working.
    const statuses = [
      (await call(t, bobEdge, { url: '/auth/me' })).statusCode,
      (await call(t, bobSession, { url: '/auth/me' })).statusCode,
    ].sort();
    expect(statuses).toEqual([200, 401]);
    expect(
      ((await call(t, owner, { url: `/v1/users/${bob.id}/sessions` })).json() as unknown[]).length,
    ).toBe(1);
    const mine = (await call(t, owner, { url: '/auth/sessions' })).json() as { id: string }[];
    const foreign = await call(t, owner, {
      method: 'DELETE',
      url: `/v1/users/${bob.id}/sessions/${mine[0]?.id ?? ''}`,
    });
    expect(foreign.statusCode).toBe(404);

    const forced = await call(t, owner, { method: 'POST', url: `/v1/users/${bob.id}/logout` });
    expect(forced.statusCode).toBe(204);
    expect((await call(t, bobSession, { url: '/auth/me' })).statusCode).toBe(401);

    const again = await login(t, bob);
    const disabled = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/users/${bob.id}`,
      payload: { status: 'disabled' },
    });
    expect(disabled.statusCode).toBe(200);
    expect((await call(t, again, { url: '/auth/me' })).statusCode).toBe(401);
    const refused = await call(t, anonymous(), {
      method: 'POST',
      url: '/auth/login',
      payload: bob,
    });
    expect(refused.statusCode).toBe(401);

    const detail = await call(t, owner, { url: `/v1/users/${bob.id}` });
    expect(detail.json()).toMatchObject({ status: 'disabled', roles: ['admin'] });
    const filtered = await call(t, owner, { url: '/v1/users?status=disabled' });
    expect(filtered.json().items.map((u: { id: string }) => u.id)).toEqual([bob.id]);
  });

  it('creates users directly and sets their password, behind a step-up', async () => {
    const plain = await asOwner(t);
    const payload = {
      email: 'Direct@Example.test',
      name: 'Direct',
      password: 'Direct-Account-Pass-77',
      roles: ['viewer'],
    };

    // Both actions are sensitive: without a recent re-authentication they are refused.
    const noStepUp = await call(t, plain, { method: 'POST', url: '/v1/users', payload });
    expect(noStepUp.statusCode).toBe(403);
    expect(noStepUp.json().code).toBe('step_up_required');

    const owner = await stepUp(t, plain, t.owner.password);
    const weak = await call(t, owner, {
      method: 'POST',
      url: '/v1/users',
      payload: { ...payload, password: 'password123456' },
    });
    expect(weak.statusCode).toBe(422);
    expect(weak.json().code).toBe('password_policy');
    const unknownRole = await call(t, owner, {
      method: 'POST',
      url: '/v1/users',
      payload: { ...payload, roles: ['ghost'] },
    });
    expect(unknownRole.statusCode).toBe(422);

    // A pending invitation for the same address is superseded by the direct creation.
    const viewer = (
      (await call(t, owner, { url: '/v1/roles' })).json() as { id: string; key: string }[]
    ).find((r) => r.key === 'viewer');
    await call(t, owner, {
      method: 'POST',
      url: '/v1/invitations',
      payload: { email: 'direct@example.test', roleId: viewer?.id },
    });

    const created = await call(t, owner, { method: 'POST', url: '/v1/users', payload });
    expect(created.statusCode, created.body).toBe(201);
    const user = created.json() as { id: string; email: string; status: string; roles: string[] };
    expect(user).toMatchObject({ email: 'direct@example.test', status: 'active', roles: ['viewer'] });
    const invitations = (await call(t, owner, { url: '/v1/invitations' })).json() as {
      email: string;
    }[];
    expect(invitations.map((i) => i.email)).not.toContain('direct@example.test');
    const duplicate = await call(t, owner, { method: 'POST', url: '/v1/users', payload });
    expect(duplicate.statusCode).toBe(409);

    // The new user signs in right away with the password the administrator chose.
    const session = await login(t, { email: 'direct@example.test', password: payload.password });
    expect((await call(t, session, { url: '/auth/me' })).statusCode).toBe(200);

    // Setting the password ends the user's sessions; the old password stops working.
    const newPassword = 'Changed-By-Admin-Pass-88';
    const set = await call(t, owner, {
      method: 'PUT',
      url: `/v1/users/${user.id}/password`,
      payload: { password: newPassword },
    });
    expect(set.statusCode, set.body).toBe(204);
    expect((await call(t, session, { url: '/auth/me' })).statusCode).toBe(401);
    const oldLogin = await call(t, anonymous(), {
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'direct@example.test', password: payload.password },
    });
    expect(oldLogin.statusCode).toBe(401);
    await login(t, { email: 'direct@example.test', password: newPassword });

    const missing = await call(t, owner, {
      method: 'PUT',
      url: '/v1/users/00000000-0000-4000-8000-000000000000/password',
      payload: { password: newPassword },
    });
    expect(missing.statusCode).toBe(404);
  });

  it('manages custom roles and protects the seeded ones', async () => {
    const owner = await asOwner(t);
    const bad = await call(t, owner, {
      method: 'POST',
      url: '/v1/roles',
      payload: { key: 'auditor', name: 'Auditor', permissions: ['audit.read', 'nope'] },
    });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().code).toBe('invalid_permission');

    const created = await call(t, owner, {
      method: 'POST',
      url: '/v1/roles',
      payload: { key: 'auditor', name: 'Auditor', permissions: ['audit.read'] },
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().id;
    const updated = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/roles/${id}`,
      payload: { permissions: ['audit.read', 'users.read'] },
    });
    expect(updated.json().permissions).toEqual(['audit.read', 'users.read']);

    const ownerRole = await roleId(t, owner, 'owner');
    const protectedEdit = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/roles/${ownerRole}`,
      payload: { permissions: ['users.read'] },
    });
    expect(protectedEdit.statusCode).toBe(409);
    expect(protectedEdit.json().code).toBe('role_protected');
    const protectedDelete = await call(t, owner, {
      method: 'DELETE',
      url: `/v1/roles/${ownerRole}`,
    });
    expect(protectedDelete.statusCode).toBe(409);

    // Grants are cached per user and invalidated when a role changes.
    const carol = await inviteAndAccept(t, owner, {
      email: 'carol@example.test',
      roleKey: 'auditor',
    });
    const session = await login(t, carol);
    expect((await call(t, session, { url: '/v1/users' })).statusCode).toBe(200);
    await call(t, owner, {
      method: 'PATCH',
      url: `/v1/roles/${id}`,
      payload: { permissions: ['audit.read'] },
    });
    expect((await call(t, session, { url: '/v1/users' })).statusCode).toBe(403);

    // A role still held by someone cannot be deleted; once unassigned it can, and its
    // permissions stop applying immediately.
    const inUse = await call(t, owner, { method: 'DELETE', url: `/v1/roles/${id}` });
    expect(inUse.statusCode).toBe(409);
    expect(inUse.json().code).toBe('role_in_use');
    const reassigned = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/users/${carol.id}`,
      payload: { roles: ['viewer'] },
    });
    expect(reassigned.statusCode).toBe(200);
    const deleted = await call(t, owner, { method: 'DELETE', url: `/v1/roles/${id}` });
    expect(deleted.statusCode).toBe(204);
    expect((await call(t, session, { url: '/v1/audit' })).statusCode).toBe(403);
  });

  it('enforces authentication and the declared permission on every /v1 route', async () => {
    const owner = await asOwner(t);
    await call(t, owner, {
      method: 'POST',
      url: '/v1/roles',
      payload: { key: 'nobody', name: 'Nobody', permissions: [] },
    });
    const nobody = await login(
      t,
      await inviteAndAccept(t, owner, { email: 'nobody@example.test', roleKey: 'nobody' }),
    );
    const routes = t.app.routeTable.filter(
      (route) => route.url.startsWith('/v1/') && !route.public,
    );
    expect(routes.length).toBeGreaterThan(10);
    for (const route of routes) {
      const url = route.url.replace(/:id/g, '01ARZ3NDEKTSV4RRFFQ69G5FAV');
      const method = route.method as 'GET' | 'POST' | 'PATCH' | 'DELETE';
      const anon = await call(t, anonymous(), { method, url, payload: {} });
      expect(anon.statusCode, `${method} ${url} anonymous`).toBe(401);
      if (route.permission) {
        const denied = await call(t, nobody, { method, url, payload: {} });
        expect(denied.statusCode, `${method} ${url} without permission`).toBe(403);
        expect(denied.json().code).toBe('forbidden');
      }
    }
  });

  it('forces enrolment when security.mfa_policy is required_all until a method is verified', async () => {
    const owner = await asOwner(t);
    const member = await inviteAndAccept(t, owner, {
      email: 'forced@example.test',
      roleKey: 'member',
    });
    // The auth plugin caches the policy for 30 s; the seed wrote the row, Stage 4 adds the API.
    await t.data.system.write
      .update(settings)
      .set({ value: 'required_all' })
      .where(eq(settings.key, 'security.mfa_policy'));
    advance(31_000);
    try {
      const session = await login(t, member);
      expect(session.response.json().state).toBe('active');
      const gated = await call(t, session, { url: '/v1/users' });
      expect(gated.statusCode).toBe(403);
      expect(gated.json().code).toBe('mfa_enrollment_required');
      const me = await call(t, session, { url: '/auth/me' });
      expect(me.statusCode).toBe(200);
      expect(me.json().mfa).toMatchObject({ enrollmentRequired: true, policy: 'required_all' });

      const enrol = await call(t, session, {
        method: 'POST',
        url: '/auth/mfa/methods',
        payload: { type: 'totp' },
      });
      expect(enrol.statusCode).toBe(200);
      const { method, totp } = enrol.json() as {
        method: { id: string };
        totp: { manualKey: string };
      };
      const verified = await call(t, session, {
        method: 'POST',
        url: '/auth/mfa/verify',
        payload: { methodId: method.id, code: totpCode(totp.manualKey) },
      });
      expect(verified.statusCode).toBe(200);
      const enrolled: Agent = { slug: 'admin', cookie: cookieOf(t, verified, 'admin') };
      expect((await call(t, enrolled, { url: '/v1/users' })).statusCode).toBe(200);
      expect((await call(t, enrolled, { url: '/auth/me' })).json().mfa.enrollmentRequired).toBe(
        false,
      );
    } finally {
      await t.data.system.write
        .update(settings)
        .set({ value: 'optional' })
        .where(eq(settings.key, 'security.mfa_policy'));
      advance(31_000);
    }
  });

  it('records api_key as the audit actor for mutations made with a key', async () => {
    const owner = await stepUp(t, await asOwner(t), t.owner.password);
    const target = await inviteAndAccept(t, owner, {
      email: 'audited@example.test',
      roleKey: 'member',
    });
    const created = await call(t, owner, {
      method: 'POST',
      url: '/v1/api-keys',
      payload: { name: 'writer', scopes: ['users.read', 'users.write'] },
    });
    expect(created.statusCode).toBe(201);
    const { id: keyId, key } = created.json() as { id: string; key: string };
    const patched = await call(t, bearer(key), {
      method: 'PATCH',
      url: `/v1/users/${target.id}`,
      payload: { name: 'Renamed by key' },
    });
    expect(patched.statusCode).toBe(200);

    const audit = await call(t, owner, {
      url: '/v1/audit?actorType=api_key&action=users.update',
    });
    expect(audit.statusCode).toBe(200);
    const entries = audit.json().items as {
      actorId: string;
      entityId: string;
      actorType: string;
    }[];
    expect(
      entries.some(
        (e) => e.actorType === 'api_key' && e.actorId === keyId && e.entityId === target.id,
      ),
    ).toBe(true);
    const byUser = await call(t, owner, { url: '/v1/audit?actorType=user&action=apikeys.create' });
    expect((byUser.json().items as { entityId: string }[]).some((e) => e.entityId === keyId)).toBe(
      true,
    );
  });

  // --- tenantless client reports and localized problems -------------------------------------

  it('records client reports from a live session and rate limits them per IP', async () => {
    const anon = await call(t, anonymous(), {
      method: 'POST',
      url: '/v1/client-errors',
      payload: { message: 'boom', url: '/site/home' },
    });
    expect(anon.statusCode).toBe(401);

    const owner = await asOwner(t);
    t.logs.lines.length = 0;
    const error = await call(t, owner, {
      method: 'POST',
      url: '/v1/client-errors',
      payload: { message: 'boom', url: '/site/home', release: '1.0.0' },
    });
    expect(error.statusCode).toBe(204);
    expect(t.logs.lines.find((entry) => entry.msg === 'boom')).toMatchObject({
      level: 'error',
      service: 'panel',
      event: 'client.error',
      url: '/site/home',
      clientRelease: '1.0.0',
    });
    expect(duplicateKeys(t.logs.raw.find((entry) => entry.includes('"msg":"boom"')) ?? '')).toEqual(
      [],
    );

    const perf = await call(t, owner, {
      method: 'POST',
      url: '/v1/client-perf',
      payload: { page: 'home', phase: 'render', durationMs: 4500, release: '1.0.0' },
    });
    expect(perf.statusCode).toBe(204);
    expect(t.logs.lines.find((entry) => entry.event === 'panel.slow_page')).toMatchObject({
      level: 'warn',
      service: 'panel',
      page: 'home',
      phase: 'render',
      durationMs: 4500,
      thresholdMs: 3000,
      clientRelease: '1.0.0',
    });

    let last = 0;
    for (let i = 0; i < 40; i += 1) {
      const res = await call(t, owner, {
        method: 'POST',
        url: '/v1/client-perf',
        remoteAddress: '203.0.113.7',
        payload: { page: 'home', phase: 'render', durationMs: 1 },
      });
      last = res.statusCode;
      if (last === 429) {
        expect(res.headers['retry-after']).toMatch(/^\d+$/);
        expect(res.json().code).toBe('rate_limited');
        break;
      }
    }
    expect(last).toBe(429);
  });

  it('returns Problem Details with field errors on validation failures', async () => {
    const res = await call(t, anonymous(), {
      method: 'POST',
      url: '/auth/login',
      payload: { password: 'x' },
    });
    expect(res.statusCode).toBe(422);
    const body = res.json();
    expect(body.code).toBe('validation_failed');
    expect(body.errors).toEqual([
      expect.objectContaining({ path: '/body/email', code: 'required' }),
    ]);
  });

  it('localizes problem titles from the request locale', async () => {
    const res = await call(t, anonymous(), {
      url: '/v1/users',
      headers: { 'accept-language': 'es-ES,es;q=0.9' },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().title).toBe('Autenticación necesaria');
  });

  it('localizes the detail and the field messages too (spec §10.3)', async () => {
    const res = await call(t, anonymous(), {
      method: 'POST',
      url: '/auth/login',
      payload: { password: 'x' },
      headers: { 'accept-language': 'es' },
    });
    expect(res.statusCode).toBe(422);
    const body = res.json();
    expect(body.title).toBe('La validación ha fallado');
    expect(body.detail).toBe('1 campo(s) no superaron la validación');
    expect(body.errors).toEqual([
      expect.objectContaining({ path: '/body/email', message: 'Este campo es obligatorio' }),
    ]);
  });
});
