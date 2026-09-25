/**
 * Auth flows (spec §9.1–§9.5): login with throttling, logout, re-authentication (step-up),
 * profile and password changes, password reset by signed link, MFA challenge, verification,
 * enrolment and recovery codes, and the user's own session list. Routes stay thin: they call
 * these functions with the request context and reply.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import type { MjolnirConfig } from '@mjolnir/config';
import {
  checkPasswordPolicy,
  dummyPasswordHash,
  hashPassword,
  needsRehash,
  sha256,
  verifyPassword,
  type KeyProvider,
} from '@mjolnir/crypto';
import { newId } from '@mjolnir/db';
import type {
  DateFormat,
  EnrollMfaBody,
  EnrollMfaResponse,
  LoginResponse,
  Me,
  MfaChallengeResponse,
  MfaMethodType,
  MfaPolicy,
  MfaVerifyBody,
  MfaVerifyResponse,
  SessionSummary,
  TimeFormat,
  UpdateProfileBody,
} from '@mjolnir/schemas';

import {
  OTP_TTL_MINUTES,
  encryptTotpSecret,
  generateRecoveryCodes,
  issueChallenge,
  mfaState,
  newTotpSecret,
  normalizeRecoveryCode,
  totpEnrolment,
  verifyOtp,
  verifyTotp,
} from './mfa.js';
import {
  consumePasswordReset,
  consumeRecoveryCode,
  countUnusedRecoveryCodes,
  deleteMfaMethod,
  deleteUnverifiedMfaMethods,
  findMfaMethod,
  findUsablePasswordReset,
  findUserByEmail,
  findUserById,
  insertMfaMethod,
  insertPasswordReset,
  listMfaMethods,
  normalizeEmail,
  toMfaMethod,
  toUser,
  updateMfaMethod,
  updateUser,
  type MfaMethodRow,
  type MfaPurpose,
  type UserRow,
} from './repository.js';
import { endSession, regenerateSession, startSession, type SessionDeps } from './sessions.js';
import {
  clearFailures,
  lockedUntil,
  recordFailure,
  retryAfterSeconds,
  throttleSubjects,
} from './throttle.js';
import type { DataLayer } from '../../db.js';
import type { RequestContext } from '../../lib/context.js';
import { t } from '../../lib/i18n.js';
import { endImpersonation } from '../../lib/impersonation.js';
import { sendEmail } from '../../lib/mailer.js';
import { MfaSenderNotConfiguredError, MfaSenderRateLimitError } from '../../lib/mfa-sender.js';
import { cachedUserGrants, isAdminGrant } from '../../lib/permissions.js';
import { AppError } from '../../lib/problem.js';
import { iso, isoOrNull } from '../../lib/schemas.js';
import { readSetting } from '../../lib/settings.js';
import { linkCodec, type LinkCodec } from '../../lib/signed-link.js';
import { panelLink } from '../../lib/urls.js';
import type { EmailSendPayload } from '../email/jobs.js';
import { fileUrlDeps } from '../files/service.js';
import { translationFeatures } from '../translations/engine.js';
import { avatarUrlOf } from '../users/avatar.js';

export const PASSWORD_RESET_MINUTES = 60;

export interface AuthDeps extends SessionDeps {
  app: FastifyInstance;
  config: MjolnirConfig;
  data: DataLayer;
  keys: KeyProvider;
  resetLinks: LinkCodec;
}

/** The auth routes need the data layer; without it (OpenAPI emit) they answer 503. */
export function authDeps(app: FastifyInstance): AuthDeps {
  if (!app.data || !app.sessions) {
    throw new AppError({ status: 503, code: 'service_unavailable' });
  }
  const { config } = app.apiConfig;
  return {
    app,
    config,
    data: app.data,
    sessions: app.sessions,
    cookies: app.cookies,
    keys: app.data.keys,
    resetLinks: linkCodec(config.SECURITY_STATE_SECRET, 'password_reset'),
  };
}

export function passwordPolicyError(
  ctx: RequestContext,
  violation: NonNullable<ReturnType<typeof checkPasswordPolicy>>,
  path = '/body/password',
): AppError {
  return new AppError({
    status: 422,
    code: 'password_policy',
    errors: [{ path, code: violation, message: t(ctx.locale, 'auth', `password.${violation}`) }],
  });
}

/** Throws the `password_policy` problem when the password is not acceptable (spec §14.3). */
export function assertPasswordAllowed(
  ctx: RequestContext,
  password: string,
  email: string,
  path?: string,
): void {
  const violation = checkPasswordPolicy(password, { email });
  if (violation) throw passwordPolicyError(ctx, violation, path);
}

async function mfaPolicyOf(ctx: RequestContext): Promise<MfaPolicy> {
  return readSetting<MfaPolicy>(ctx.db.read, 'security.mfa_policy');
}

function userPrincipal(
  ctx: RequestContext,
): Extract<RequestContext['principal'], { kind: 'user' }> {
  if (ctx.principal.kind !== 'user') {
    throw new AppError({ status: 403, code: 'forbidden', detail: 'a user session is required' });
  }
  return ctx.principal;
}

async function currentUser(ctx: RequestContext, userId: string): Promise<UserRow> {
  const user = await findUserById(ctx.db.read, userId);
  if (!user) throw new AppError({ status: 401, code: 'unauthorized' });
  return user;
}

export function availableMfaMethods(app: FastifyInstance): MfaMethodType[] {
  const methods: MfaMethodType[] = ['totp', 'email'];
  if (app.mfaSender.configured) methods.push('whatsapp');
  return methods;
}

/**
 * Tenant-aware variant of {@link availableMfaMethods} for the ctx-scoped routes (`/auth/me`,
 * enrolment): a sender can be wired up globally yet unreachable for this tenant specifically (no
 * own channel and fallback disabled), and such a tenant must not be offered `whatsapp` at all
 * (plan Stage 7 acceptance criterion 5), not merely fail once it tries to enrol.
 */
export async function availableMfaMethodsForRequest(
  app: FastifyInstance,
  ctx: RequestContext,
): Promise<MfaMethodType[]> {
  const methods: MfaMethodType[] = ['totp', 'email'];
  if (app.mfaSender.configured && (await app.mfaSender.isAvailableFor(ctx)))
    methods.push('whatsapp');
  return methods;
}

// --- login / logout / reauth ----------------------------------------------------------------

export async function login(
  deps: AuthDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  body: { email: string; password: string },
): Promise<LoginResponse> {
  const ctx = request.ctx;
  const system = deps.data.system.forRequest();
  const now = new Date();
  const subjects = throttleSubjects(body.email, request.ip);
  const policy = {
    maxAttempts: deps.config.SECURITY_LOGIN_MAX_ATTEMPTS,
    lockMinutes: deps.config.SECURITY_LOGIN_LOCK_MINUTES,
  };

  const lock = await lockedUntil(system, ctx.tenant.id, subjects, now);
  if (lock) {
    ctx.log.warn({ retryAfter: retryAfterSeconds(lock, now) }, 'login refused: subject locked');
    throw new AppError({
      status: 401,
      code: 'invalid_credentials',
      headers: { 'retry-after': String(retryAfterSeconds(lock, now)) },
    });
  }

  const user = await findUserByEmail(ctx.db.read, body.email);
  // Unknown users are verified against a real hash so that timing does not reveal existence.
  const hash = user?.passwordHash ?? (await dummyPasswordHash());
  const valid = await verifyPassword(hash, body.password);
  if (!user || !user.passwordHash || user.status !== 'active' || !valid) {
    const newLock = await recordFailure(system, ctx.tenant.id, subjects, policy, now);
    if (newLock) {
      ctx.log.warn({ userId: user?.id }, 'login subject locked after repeated failures');
      await ctx.audit({
        action: 'auth.lockout',
        entityType: 'user',
        entityId: user?.id ?? null,
        after: { until: newLock.toISOString() },
      });
    }
    throw new AppError({
      status: 401,
      code: 'invalid_credentials',
      ...(newLock ? { headers: { 'retry-after': String(retryAfterSeconds(newLock, now)) } } : {}),
    });
  }

  await clearFailures(system, ctx.tenant.id, subjects);
  if (needsRehash(user.passwordHash)) {
    await updateUser(ctx.db.write, user.id, { passwordHash: await hashPassword(body.password) });
  }
  // A login from a browser that still holds a live session replaces it (spec §9.1).
  const existing = ctx.principal.kind === 'user' ? ctx.principal.sessionId : null;
  if (existing) await deps.sessions.delete(existing);

  const mfaPolicy = await mfaPolicyOf(ctx);
  const grants = await cachedUserGrants(ctx.cache, ctx.db.read, ctx.tenant.id, user.id);
  const permissions = new Set(grants.permissions);
  const mfa = await mfaState(ctx.db.read, user.id, mfaPolicy, permissions);
  const state = mfa.methods.length > 0 ? 'pending_mfa' : 'active';

  const session = await startSession(deps, request, reply, {
    tenantId: ctx.tenant.id,
    slug: ctx.tenant.slug,
    userId: user.id,
    state,
    mfaVerifiedAt: null,
  });
  await updateUser(ctx.db.write, user.id, { lastLoginAt: now });
  ctx.principal = {
    kind: 'user',
    id: user.id,
    sessionId: session.id,
    roles: grants.roles,
    mfaVerifiedAt: null,
  };
  ctx.permissions = permissions;
  await ctx.audit({
    action: 'auth.login',
    entityType: 'user',
    entityId: user.id,
    after: { state },
  });
  return { state, mfa };
}

export async function logout(
  deps: AuthDeps,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const ctx = request.ctx;
  if (ctx.principal.kind === 'impersonation') {
    // Closes the record in both audit logs and deletes the session (spec §6.6).
    await endImpersonation(
      { data: deps.data, sessions: deps.sessions, log: ctx.log },
      { sessionId: ctx.principal.sessionId },
      'logout',
      { requestId: request.id, ip: request.ip, userAgent: request.headers['user-agent'] ?? null },
    );
    await endSession(deps, reply, ctx.tenant.slug, null);
    return;
  }
  const sessionId = ctx.principal.kind === 'user' ? ctx.principal.sessionId : null;
  await endSession(deps, reply, ctx.tenant.slug, sessionId);
  if (ctx.principal.kind === 'user') {
    await ctx.audit({ action: 'auth.logout', entityType: 'user', entityId: ctx.principal.id });
  }
}

/** Password re-entry as step-up (spec §9.5) for users without MFA; refreshes `mfa_verified_at`. */
export async function reauth(
  deps: AuthDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  password: string,
): Promise<MfaVerifyResponse> {
  const ctx = request.ctx;
  const principal = userPrincipal(ctx);
  const user = await currentUser(ctx, principal.id);
  const valid = user.passwordHash ? await verifyPassword(user.passwordHash, password) : false;
  if (!valid) throw new AppError({ status: 401, code: 'invalid_credentials' });
  const session = await deps.sessions.get(principal.sessionId);
  if (!session) throw new AppError({ status: 401, code: 'unauthorized' });
  const now = new Date();
  await regenerateSession(deps, reply, ctx.tenant.slug, session, { mfaVerifiedAt: now });
  await ctx.audit({ action: 'auth.reauth', entityType: 'user', entityId: user.id });
  return { state: session.state, mfaVerifiedAt: now.toISOString() };
}

// --- me / profile / password ----------------------------------------------------------------

export async function me(deps: AuthDeps, request: FastifyRequest): Promise<Me> {
  const ctx = request.ctx;
  if (ctx.principal.kind === 'impersonation') return impersonatedMe(deps, ctx, ctx.principal);
  const principal = userPrincipal(ctx);
  const user = await currentUser(ctx, principal.id);
  const session = await deps.sessions.get(principal.sessionId);
  if (!session) throw new AppError({ status: 401, code: 'unauthorized' });
  const mfa = await mfaState(ctx.db.read, user.id, await mfaPolicyOf(ctx), ctx.permissions);
  return {
    user: toUser(user, await avatarUrlOf(ctx, fileUrlDeps(deps.config), user)),
    tenant: {
      id: ctx.tenant.id,
      slug: ctx.tenant.slug,
      name: ctx.tenant.name,
      isSystem: ctx.tenant.isSystem,
    },
    permissions: [...ctx.permissions].sort(),
    roles: principal.roles,
    locale: ctx.locale,
    display: await displayFormats(ctx),
    session: {
      id: session.id,
      state: session.state,
      mfaVerifiedAt: isoOrNull(session.mfaVerifiedAt),
    },
    mfa,
    impersonation: null,
    features: {
      mfaMethods: await availableMfaMethodsForRequest(deps.app, ctx),
      aiCapabilities: await ctx.ai.capabilities(),
      translation: await translationFeatures(ctx, deps.config),
    },
  };
}

/** Every reader of the tenant needs these, not only holders of `settings.read`. */
async function displayFormats(ctx: RequestContext): Promise<Me['display']> {
  return {
    dateFormat: (await ctx.settings.get<DateFormat>('general.date_format')) ?? 'locale',
    timeFormat: (await ctx.settings.get<TimeFormat>('general.time_format')) ?? 'locale',
  };
}

/** `/auth/me` of a platform admin acting inside the tenant (spec §6.6 step 5). */
async function impersonatedMe(
  deps: AuthDeps,
  ctx: RequestContext,
  principal: Extract<RequestContext['principal'], { kind: 'impersonation' }>,
): Promise<Me> {
  const session = await deps.sessions.get(principal.sessionId);
  if (!session) throw new AppError({ status: 401, code: 'unauthorized' });
  const policy = await mfaPolicyOf(ctx);
  return {
    user: null,
    tenant: {
      id: ctx.tenant.id,
      slug: ctx.tenant.slug,
      name: ctx.tenant.name,
      isSystem: ctx.tenant.isSystem,
    },
    permissions: [...ctx.permissions].sort(),
    roles: [principal.roleKey],
    locale: ctx.locale,
    display: await displayFormats(ctx),
    session: {
      id: session.id,
      state: session.state,
      mfaVerifiedAt: isoOrNull(session.mfaVerifiedAt),
    },
    // The platform step-up satisfies the tenant's MFA policy (spec §6.6 step 5).
    mfa: { methods: [], enrollmentRequired: false, policy, hasRecoveryCodes: false },
    impersonation: {
      platformUserId: principal.platformUserId,
      roleKey: principal.roleKey,
      expiresAt: principal.expiresAt.toISOString(),
      reason: principal.reason,
    },
    features: {
      mfaMethods: [],
      aiCapabilities: await ctx.ai.capabilities(),
      translation: await translationFeatures(ctx, deps.config),
    },
  };
}

export async function updateProfile(
  request: FastifyRequest,
  body: UpdateProfileBody,
): Promise<void> {
  const ctx = request.ctx;
  const principal = userPrincipal(ctx);
  const before = await currentUser(ctx, principal.id);
  const patch: Partial<Pick<UserRow, 'name' | 'locale' | 'timezone'>> = {};
  if (body.name !== undefined) patch.name = body.name;
  if (body.locale !== undefined) patch.locale = body.locale;
  if (body.timezone !== undefined) patch.timezone = body.timezone;
  await ctx.db.transaction(async (tx) => {
    await updateUser(tx, before.id, patch);
    await ctx.audit({
      action: 'auth.profile.update',
      entityType: 'user',
      entityId: before.id,
      before: { name: before.name, locale: before.locale, timezone: before.timezone },
      after: patch,
    });
  });
}

/** Changes the password after a step-up and revokes every other session (spec §9.3). */
export async function changePassword(
  deps: AuthDeps,
  request: FastifyRequest,
  body: { currentPassword: string; newPassword: string },
): Promise<void> {
  const ctx = request.ctx;
  const principal = userPrincipal(ctx);
  ctx.requireStepUp();
  const user = await currentUser(ctx, principal.id);
  const valid = user.passwordHash
    ? await verifyPassword(user.passwordHash, body.currentPassword)
    : false;
  if (!valid) throw new AppError({ status: 401, code: 'invalid_credentials' });
  assertPasswordAllowed(ctx, body.newPassword, user.email, '/body/newPassword');
  const passwordHash = await hashPassword(body.newPassword);
  await ctx.db.transaction(async (tx) => {
    await updateUser(tx, user.id, { passwordHash });
    await ctx.audit({ action: 'auth.password.change', entityType: 'user', entityId: user.id });
  });
  const revoked = await deps.sessions.deleteByUser(ctx.tenant.id, user.id, principal.sessionId);
  ctx.log.info({ revoked }, 'password changed; other sessions revoked');
}

// --- password reset -------------------------------------------------------------------------

/** Always succeeds (spec §9.3): the email is sent only when an active user owns the address. */
export async function forgotPassword(
  deps: AuthDeps,
  request: FastifyRequest,
  email: string,
): Promise<void> {
  const ctx = request.ctx;
  const user = await findUserByEmail(ctx.db.read, email);
  if (!user || user.status !== 'active') {
    ctx.log.info('password reset requested for an unknown or inactive address');
    return;
  }
  const now = new Date();
  const { token, secret } = deps.resetLinks.issue(ctx.tenant.id);
  await insertPasswordReset(ctx.db.write, {
    userId: user.id,
    tokenHash: sha256(secret),
    expiresAt: new Date(now.getTime() + PASSWORD_RESET_MINUTES * 60_000),
  });
  // Delivered off the request path (spec §11.6) so that the response time reveals nothing.
  const payload: EmailSendPayload = {
    to: user.email,
    template: 'password_reset',
    locale: user.locale ?? ctx.locale,
    params: {
      minutes: PASSWORD_RESET_MINUTES,
      link: panelLink(deps.config, ctx.tenant, '/reset-password', { token }),
    },
  };
  await ctx.jobs.enqueue('email.send', payload);
}

export async function resetPassword(
  deps: AuthDeps,
  request: FastifyRequest,
  body: { token: string; password: string },
): Promise<void> {
  const ctx = request.ctx;
  const parsed = deps.resetLinks.parse(body.token, ctx.tenant.id);
  if (!parsed) throw new AppError({ status: 401, code: 'invalid_token' });
  const now = new Date();
  const reset = await findUsablePasswordReset(ctx.db.write, sha256(parsed.secret), now);
  if (!reset) throw new AppError({ status: 401, code: 'invalid_token' });
  const user = await findUserById(ctx.db.write, reset.userId);
  if (!user || user.status === 'disabled')
    throw new AppError({ status: 401, code: 'invalid_token' });
  assertPasswordAllowed(ctx, body.password, user.email);
  const passwordHash = await hashPassword(body.password);
  await ctx.db.transaction(async (tx) => {
    if (!(await consumePasswordReset(tx, reset.id, now))) {
      throw new AppError({ status: 401, code: 'invalid_token' });
    }
    await updateUser(tx, user.id, {
      passwordHash,
      emailVerifiedAt: user.emailVerifiedAt ?? now,
      status: 'active',
    });
    ctx.principal = { kind: 'user', id: user.id, sessionId: '', roles: [], mfaVerifiedAt: null };
    await ctx.audit({ action: 'auth.password.reset', entityType: 'user', entityId: user.id });
  });
  const revoked = await deps.sessions.deleteByUser(ctx.tenant.id, user.id);
  ctx.log.info({ userId: user.id, revoked }, 'password reset; all sessions revoked');
}

// --- MFA ------------------------------------------------------------------------------------

async function deliverCode(
  deps: AuthDeps,
  ctx: RequestContext,
  method: MfaMethodRow,
  code: string,
): Promise<void> {
  if (!method.destination) throw new AppError({ status: 400, code: 'bad_request' });
  if (method.type === 'email') {
    await sendEmail({ mailers: deps.app.mailers, config: deps.config }, ctx, {
      to: method.destination,
      template: 'otp',
      locale: ctx.locale,
      params: { code, minutes: OTP_TTL_MINUTES },
    });
    return;
  }
  try {
    await deps.app.mfaSender.send(ctx, method.destination, code);
  } catch (err) {
    if (err instanceof MfaSenderNotConfiguredError) {
      throw new AppError({ status: 409, code: 'mfa_sender_unavailable', cause: err });
    }
    if (err instanceof MfaSenderRateLimitError) {
      throw new AppError({ status: 429, code: 'rate_limited', cause: err });
    }
    throw err;
  }
}

/** Purpose of a challenge or verification given the session state and the method (spec §9.4). */
function purposeFor(sessionState: string, method: MfaMethodRow | null): MfaPurpose {
  if (sessionState === 'pending_mfa') return 'login';
  if (method && method.verifiedAt === null) return 'enroll';
  return 'step_up';
}

export async function challenge(
  deps: AuthDeps,
  request: FastifyRequest,
  methodId: string,
): Promise<MfaChallengeResponse> {
  const ctx = request.ctx;
  const principal = userPrincipal(ctx);
  const session = await deps.sessions.get(principal.sessionId);
  if (!session) throw new AppError({ status: 401, code: 'unauthorized' });
  const method = await findMfaMethod(ctx.db.read, principal.id, methodId);
  if (!method) throw new AppError({ status: 404, code: 'not_found' });
  if (method.type === 'totp') {
    throw new AppError({ status: 400, code: 'bad_request', detail: 'TOTP needs no challenge' });
  }
  const purpose = purposeFor(session.state, method);
  if (purpose !== 'enroll' && method.verifiedAt === null) {
    throw new AppError({ status: 404, code: 'not_found' });
  }
  const issued = await issueChallenge(ctx.db.write, method, purpose, new Date());
  await deliverCode(deps, ctx, method, issued.code);
  return { challengeId: issued.id, expiresAt: issued.expiresAt.toISOString() };
}

export async function verify(
  deps: AuthDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  body: MfaVerifyBody,
): Promise<MfaVerifyResponse> {
  const ctx = request.ctx;
  const principal = userPrincipal(ctx);
  const session = await deps.sessions.get(principal.sessionId);
  if (!session) throw new AppError({ status: 401, code: 'unauthorized' });
  const now = new Date();
  let recoveryCodes: string[] | undefined;
  let action = 'auth.mfa.verify';
  let methodId: string | null = null;

  if (body.recoveryCode !== undefined) {
    if (session.state !== 'pending_mfa' && purposeFor(session.state, null) !== 'step_up') {
      throw new AppError({ status: 400, code: 'bad_request' });
    }
    const codeHash = sha256(normalizeRecoveryCode(body.recoveryCode));
    const used = await consumeRecoveryCode(ctx.db.write, principal.id, codeHash, now);
    if (!used) throw new AppError({ status: 401, code: 'invalid_code' });
    action = 'auth.mfa.recovery';
  } else {
    if (!body.methodId || !body.code) {
      throw new AppError({
        status: 422,
        code: 'validation_failed',
        errors: [{ path: '/body/code', code: 'required', message: 'code is required' }],
      });
    }
    const method = await findMfaMethod(ctx.db.write, principal.id, body.methodId);
    if (!method) throw new AppError({ status: 404, code: 'not_found' });
    const purpose = purposeFor(session.state, method);
    if (purpose !== 'enroll' && method.verifiedAt === null) {
      throw new AppError({ status: 404, code: 'not_found' });
    }
    methodId = method.id;
    const ok =
      method.type === 'totp'
        ? await verifyTotp(ctx.db.write, deps.keys, method, body.code, now)
        : (await verifyOtp(ctx.db.write, method, purpose, body.code, now)) === 'ok';
    if (!ok) throw new AppError({ status: 401, code: 'invalid_code' });

    if (purpose === 'enroll') {
      action = 'auth.mfa.enroll';
      const others = (await listMfaMethods(ctx.db.write, principal.id)).filter(
        (row) => row.id !== method.id && row.verifiedAt !== null,
      );
      await updateMfaMethod(ctx.db.write, method.id, {
        verifiedAt: now,
        isPrimary: others.length === 0,
      });
      if ((await countUnusedRecoveryCodes(ctx.db.write, principal.id)) === 0) {
        recoveryCodes = await generateRecoveryCodes(ctx.db.write, principal.id);
      }
    }
  }

  await regenerateSession(deps, reply, ctx.tenant.slug, session, {
    state: 'active',
    mfaVerifiedAt: now,
  });
  await ctx.audit({
    action,
    entityType: 'user',
    entityId: principal.id,
    after: methodId ? { methodId } : undefined,
  });
  return {
    state: 'active',
    mfaVerifiedAt: now.toISOString(),
    ...(recoveryCodes ? { recoveryCodes } : {}),
  };
}

export async function listMethods(request: FastifyRequest): Promise<EnrollMfaResponse['method'][]> {
  const principal = userPrincipal(request.ctx);
  const rows = await listMfaMethods(request.ctx.db.read, principal.id);
  return rows.map(toMfaMethod);
}

export async function enrol(
  deps: AuthDeps,
  request: FastifyRequest,
  body: EnrollMfaBody,
): Promise<EnrollMfaResponse> {
  const ctx = request.ctx;
  const principal = userPrincipal(ctx);
  const user = await currentUser(ctx, principal.id);
  if (!(await availableMfaMethodsForRequest(deps.app, ctx)).includes(body.type)) {
    throw new AppError({ status: 409, code: 'mfa_sender_unavailable' });
  }
  // Re-enrolling an existing method is a security-sensitive change: users who already have a
  // verified method must have proven possession recently.
  const verified = (await listMfaMethods(ctx.db.read, principal.id)).some(
    (row) => row.verifiedAt !== null,
  );
  if (verified) ctx.requireStepUp();

  const id = newId();
  let destination: string | null = null;
  let secretEnc: string | null = null;
  let base32: string | null = null;
  if (body.type === 'totp') {
    base32 = newTotpSecret();
    secretEnc = encryptTotpSecret(deps.keys, id, base32);
  } else if (body.type === 'email') {
    destination = user.email;
  } else {
    if (!body.destination) {
      throw new AppError({
        status: 422,
        code: 'validation_failed',
        errors: [
          { path: '/body/destination', code: 'required', message: 'destination is required' },
        ],
      });
    }
    destination = body.destination.trim();
  }

  const method = await ctx.db.transaction(async (tx) => {
    await deleteUnverifiedMfaMethods(tx, user.id, body.type);
    const row = await insertMfaMethod(tx, {
      id,
      userId: user.id,
      type: body.type,
      secretEnc,
      destination,
    });
    await ctx.audit({
      action: 'auth.mfa.enroll_started',
      entityType: 'user',
      entityId: user.id,
      after: { methodId: id, type: body.type },
    });
    return row;
  });

  const response: EnrollMfaResponse = { method: toMfaMethod(method) };
  if (base32) {
    response.totp = await totpEnrolment(base32, deps.config.APP_NAME, user.email);
  } else {
    const issued = await issueChallenge(ctx.db.write, method, 'enroll', new Date());
    await deliverCode(deps, ctx, method, issued.code);
    response.challenge = { challengeId: issued.id, expiresAt: issued.expiresAt.toISOString() };
  }
  return response;
}

export async function removeMethod(request: FastifyRequest, methodId: string): Promise<void> {
  const ctx = request.ctx;
  const principal = userPrincipal(ctx);
  ctx.requireStepUp();
  const method = await findMfaMethod(ctx.db.read, principal.id, methodId);
  if (!method) throw new AppError({ status: 404, code: 'not_found' });
  const remaining = (await listMfaMethods(ctx.db.read, principal.id)).filter(
    (row) => row.id !== method.id && row.verifiedAt !== null,
  );
  if (method.verifiedAt !== null && remaining.length === 0) {
    const policy = await mfaPolicyOf(ctx);
    const forced =
      policy === 'required_all' || (policy === 'required_admins' && isAdminGrant(ctx.permissions));
    if (forced) {
      throw new AppError({
        status: 409,
        code: 'conflict',
        detail: 'the policy requires at least one MFA method',
      });
    }
  }
  await ctx.db.transaction(async (tx) => {
    await deleteMfaMethod(tx, method.id);
    if (method.isPrimary && remaining[0]) {
      await updateMfaMethod(tx, remaining[0].id, { isPrimary: true });
    }
    await ctx.audit({
      action: 'auth.mfa.remove',
      entityType: 'user',
      entityId: principal.id,
      before: { methodId: method.id, type: method.type },
    });
  });
}

export async function regenerateRecoveryCodes(request: FastifyRequest): Promise<string[]> {
  const ctx = request.ctx;
  const principal = userPrincipal(ctx);
  ctx.requireStepUp();
  return ctx.db.transaction(async (tx) => {
    const codes = await generateRecoveryCodes(tx, principal.id);
    await ctx.audit({
      action: 'auth.mfa.recovery_codes',
      entityType: 'user',
      entityId: principal.id,
    });
    return codes;
  });
}

// --- sessions -------------------------------------------------------------------------------

export async function listSessions(
  deps: AuthDeps,
  request: FastifyRequest,
): Promise<SessionSummary[]> {
  const ctx = request.ctx;
  const principal = userPrincipal(ctx);
  const rows = await deps.sessions.listByUser(ctx.tenant.id, principal.id);
  return rows.map((row) => ({
    id: row.id,
    state: row.state,
    mfaVerifiedAt: isoOrNull(row.mfaVerifiedAt),
    createdAt: iso(row.createdAt),
    lastSeenAt: iso(row.lastSeenAt),
    idleExpiresAt: iso(row.idleExpiresAt),
    absoluteExpiresAt: iso(row.absoluteExpiresAt),
    ip: row.ip,
    userAgent: row.userAgent,
    current: row.id === principal.sessionId,
  }));
}

export async function revokeSession(
  deps: AuthDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  sessionId: string,
): Promise<void> {
  const ctx = request.ctx;
  const principal = userPrincipal(ctx);
  const session = await deps.sessions.get(sessionId);
  if (!session || session.tenantId !== ctx.tenant.id || session.userId !== principal.id) {
    throw new AppError({ status: 404, code: 'not_found' });
  }
  if (session.id === principal.sessionId) {
    await endSession(deps, reply, ctx.tenant.slug, session.id);
  } else {
    await deps.sessions.delete(session.id);
  }
  await ctx.audit({
    action: 'auth.session.revoke',
    entityType: 'session',
    entityId: session.id,
  });
}

export { normalizeEmail };
