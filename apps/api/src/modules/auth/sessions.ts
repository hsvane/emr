/**
 * Session lifecycle helpers (spec §9.1): opaque token minting, cookie writing, id regeneration
 * at login, MFA completion and privilege changes, and revocation. Sessions live in the
 * `SessionStore` of the system database; only their SHA-256 is ever stored.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';

import type { MjolnirConfig } from '@mjolnir/config';
import { randomToken, sha256 } from '@mjolnir/crypto';

import {
  clearedCookieOptions,
  sessionCookieName,
  sessionCookieOptions,
  type CookiePolicy,
} from '../../lib/cookies.js';
import type { Session, SessionState, SessionStore } from '../../stores/session-store.js';

export interface SessionDeps {
  config: Pick<MjolnirConfig, 'SECURITY_SESSION_IDLE_MINUTES' | 'SECURITY_SESSION_ABSOLUTE_HOURS'>;
  sessions: SessionStore;
  cookies: CookiePolicy;
}

export interface StartSessionInput {
  tenantId: string;
  slug: string;
  userId: string;
  state: SessionState;
  mfaVerifiedAt: Date | null;
}

export function setSessionCookie(
  deps: SessionDeps,
  reply: FastifyReply,
  slug: string,
  token: string,
  absoluteExpiresAt: Date,
): void {
  reply.setCookie(
    sessionCookieName(deps.cookies, slug),
    token,
    sessionCookieOptions(deps.cookies, absoluteExpiresAt),
  );
}

/** Creates a session for the user and sets its cookie on the reply. */
export async function startSession(
  deps: SessionDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  input: StartSessionInput,
): Promise<Session> {
  const now = new Date();
  const token = randomToken(32);
  const session = await deps.sessions.create({
    tokenHash: sha256(token),
    tenantId: input.tenantId,
    userId: input.userId,
    impersonatorUserId: null,
    roleKey: null,
    state: input.state,
    mfaVerifiedAt: input.mfaVerifiedAt,
    idleExpiresAt: new Date(now.getTime() + deps.config.SECURITY_SESSION_IDLE_MINUTES * 60_000),
    absoluteExpiresAt: new Date(
      now.getTime() + deps.config.SECURITY_SESSION_ABSOLUTE_HOURS * 3_600_000,
    ),
    ip: request.ip,
    userAgent: request.headers['user-agent']?.slice(0, 512) ?? null,
    reason: null,
  });
  setSessionCookie(deps, reply, input.slug, token, session.absoluteExpiresAt);
  return session;
}

/**
 * Rotates the token of a session (spec §9.1: at MFA completion and privilege changes) and
 * applies `patch`; the absolute expiry is kept.
 */
export async function regenerateSession(
  deps: SessionDeps,
  reply: FastifyReply,
  slug: string,
  session: Session,
  patch: { state?: SessionState; mfaVerifiedAt?: Date | null },
): Promise<void> {
  const token = randomToken(32);
  const now = new Date();
  await deps.sessions.update(session.id, {
    tokenHash: sha256(token),
    lastSeenAt: now,
    idleExpiresAt: new Date(now.getTime() + deps.config.SECURITY_SESSION_IDLE_MINUTES * 60_000),
    ...patch,
  });
  setSessionCookie(deps, reply, slug, token, session.absoluteExpiresAt);
}

export async function endSession(
  deps: SessionDeps,
  reply: FastifyReply,
  slug: string,
  sessionId: string | null,
): Promise<void> {
  if (sessionId) await deps.sessions.delete(sessionId);
  reply.clearCookie(sessionCookieName(deps.cookies, slug), clearedCookieOptions(deps.cookies));
}

/** Removes every session past either expiry; a cron calls this from Stage 5 on. */
export async function cleanupExpiredSessions(
  sessions: SessionStore,
  now = new Date(),
): Promise<number> {
  return sessions.deleteExpired(now);
}
