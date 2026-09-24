/**
 * Principal resolution and authorization (spec §9.1, §9.5, §9.6, §9.7, §4.5 step 6). Runs after
 * the ctx plugin on the tenant-scoped route scopes: a bearer API key or the tenant's session
 * cookie becomes `ctx.principal`, the effective permissions are loaded (cached 30 s), the
 * route's static `permission` / `session` requirement is enforced and `ctx.requireStepUp` is
 * installed. Sessions in `pending_mfa`, and sessions the MFA policy forces to enrol, may only
 * reach the MFA routes, `/auth/logout` and `/auth/me`.
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';

import { sha256 } from '@mjolnir/crypto';
import { apiKeys, users } from '@mjolnir/db/schema/tenant';
import type { MfaPolicy } from '@mjolnir/schemas';

import { SCOPED_PREFIXES, parseApiKey } from './ctx.js';
import type { Principal, RequestContext } from '../lib/context.js';
import { sessionCookieName } from '../lib/cookies.js';
import { endImpersonation } from '../lib/impersonation.js';
import { cachedUserGrants, isAdminGrant } from '../lib/permissions.js';
import { AppError } from '../lib/problem.js';
import { findRoleByKey, listRolePermissions } from '../modules/roles/repository.js';
import type { Session, SessionStore } from '../stores/session-store.js';

/** Routes a `pending_mfa` session, or one that must enrol, may call (spec §9.1). */
const MFA_ALLOWED = ['/auth/mfa/', '/auth/logout', '/auth/me'];
/** `last_seen_at` and `last_used_at` are written at most this often (spec §9.1, §9.6). */
const TOUCH_INTERVAL_MS = 60_000;
export const STEP_UP_DEFAULT_MINUTES = 5;

const now = () => new Date();

function isMfaAllowed(route: string): boolean {
  return MFA_ALLOWED.some((prefix) => route === prefix || route.startsWith(prefix));
}

export function sessionAlive(session: Session, at: Date): boolean {
  return session.idleExpiresAt > at && session.absoluteExpiresAt > at;
}

/** Bearer values anywhere in the query string are refused (spec §9.6): they end up in logs. */
function rejectKeysInQuery(request: FastifyRequest, prefix: string): void {
  const query = request.query as Record<string, unknown> | undefined;
  if (!query) return;
  for (const value of Object.values(query)) {
    const values = Array.isArray(value) ? value : [value];
    for (const item of values) {
      if (typeof item === 'string' && parseApiKey(item, prefix)) {
        throw new AppError({
          status: 400,
          code: 'bad_request',
          detail: 'API keys are accepted in the Authorization header only',
        });
      }
    }
  }
}

export interface ResolvedPrincipal {
  principal: Principal;
  permissions: string[];
  session: Session | null;
}

const authPlugin: FastifyPluginAsync = async (app) => {
  const { config } = app.apiConfig;
  // A platform setting (spec §5.3): read per request so a change applies without a restart.
  const idleMs = () => config.SECURITY_SESSION_IDLE_MINUTES * 60_000;
  const supportedLocales = new Set(
    config.APP_SUPPORTED_LOCALES.split(',')
      .map((locale) => locale.trim())
      .filter(Boolean),
  );

  function mfaPolicy(ctx: RequestContext): Promise<MfaPolicy> {
    return ctx.settings.get<MfaPolicy>('security.mfa_policy');
  }

  async function resolveApiKey(
    request: FastifyRequest,
    ctx: RequestContext,
    fullKey: string,
    slug: string,
  ): Promise<ResolvedPrincipal> {
    // The tenant was resolved from the key's own slug; a hint pointing elsewhere, including an
    // explicit `X-Tenant` that disagrees with the key, is a mismatch (spec §6.3).
    const header = request.headers['x-tenant'];
    const explicit = (Array.isArray(header) ? header[0] : header)?.trim().toLowerCase();
    if (slug !== ctx.tenant.slug || (explicit && explicit !== slug)) {
      throw new AppError({ status: 403, code: 'tenant_mismatch' });
    }
    const keyHash = sha256(fullKey);
    const [row] = await ctx.db.read
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.keyHash, keyHash), isNull(apiKeys.revokedAt)))
      .limit(1);
    const at = now();
    if (!row || (row.expiresAt && row.expiresAt <= at)) {
      throw new AppError({ status: 401, code: 'unauthorized', detail: 'invalid API key' });
    }
    if (!row.lastUsedAt || at.getTime() - row.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
      await ctx.db.write.update(apiKeys).set({ lastUsedAt: at }).where(eq(apiKeys.id, row.id));
    }
    return {
      principal: { kind: 'api_key', id: row.id, scopes: row.scopes },
      permissions: row.scopes,
      session: null,
    };
  }

  async function resolveSession(
    ctx: RequestContext,
    sessions: SessionStore,
    token: string,
  ): Promise<ResolvedPrincipal | null> {
    const session = await sessions.getByTokenHash(sha256(token));
    if (!session) return null;
    if (session.tenantId !== ctx.tenant.id) {
      // Cookies are per tenant slug, so this only happens when a slug was reassigned.
      throw new AppError({ status: 403, code: 'tenant_mismatch' });
    }
    const at = now();
    if (!sessionAlive(session, at)) {
      if (session.userId === null && app.data) {
        await endImpersonation(
          { data: app.data, sessions, log: ctx.log },
          { sessionId: session.id },
          'expired',
        );
      }
      await sessions.delete(session.id);
      return null;
    }
    if (session.userId === null) return resolveImpersonation(ctx, sessions, session, at);
    const [user] = await ctx.db.read
      .select({ id: users.id, status: users.status, locale: users.locale })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);
    if (!user || user.status !== 'active') {
      await sessions.delete(session.id);
      return null;
    }
    // The user's own locale wins over the negotiated one (spec §15.1 chain).
    if (user.locale && supportedLocales.has(user.locale)) ctx.locale = user.locale;
    if (at.getTime() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
      await sessions.touch(session.id, at, new Date(at.getTime() + idleMs()));
    }
    const grants = await cachedUserGrants(ctx.cache, ctx.db.read, ctx.tenant.id, user.id);
    return {
      principal: {
        kind: 'user',
        id: user.id,
        sessionId: session.id,
        roles: grants.roles,
        mfaVerifiedAt: session.mfaVerifiedAt,
      },
      permissions: grants.permissions,
      session,
    };
  }

  /**
   * A user-less session is an impersonation (spec §6.6): the principal is the platform admin
   * acting as the tenant's support role, whose permissions are loaded on every request so the
   * tenant's changes to that role apply immediately. `platform.*` grants never travel with it.
   */
  async function resolveImpersonation(
    ctx: RequestContext,
    sessions: SessionStore,
    session: Session,
    at: Date,
  ): Promise<ResolvedPrincipal | null> {
    if (!app.data || session.impersonatorUserId === null || session.roleKey === null) {
      await sessions.delete(session.id);
      return null;
    }
    const deps = { data: app.data, sessions, log: ctx.log };
    const role = await findRoleByKey(ctx.db.read, session.roleKey);
    if (!role) {
      await endImpersonation(deps, { sessionId: session.id }, 'role_missing');
      return null;
    }
    const permissions = (await listRolePermissions(ctx.db.read, role.id)).filter(
      (permission) => !permission.startsWith('platform.'),
    );
    if (at.getTime() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
      await sessions.touch(session.id, at, new Date(at.getTime() + idleMs()));
    }
    return {
      principal: {
        kind: 'impersonation',
        platformUserId: session.impersonatorUserId,
        sessionId: session.id,
        roleKey: session.roleKey,
        expiresAt: session.absoluteExpiresAt,
        reason: session.reason ?? '',
      },
      permissions,
      session,
    };
  }

  /** Any live session cookie of any tenant; used by routes that run without a tenant. */
  async function anyLiveSession(request: FastifyRequest, sessions: SessionStore): Promise<boolean> {
    const at = now();
    for (const [name, value] of Object.entries(request.cookies)) {
      if (!value || !(name.startsWith('sid_') || name.startsWith('__Host-sid_'))) continue;
      const session = await sessions.getByTokenHash(sha256(value));
      if (session && sessionAlive(session, at)) return true;
    }
    return false;
  }

  function install(ctx: RequestContext, resolved: ResolvedPrincipal): void {
    ctx.principal = resolved.principal;
    ctx.permissions = new Set(resolved.permissions);
    ctx.requireStepUp = (maxAgeMinutes = STEP_UP_DEFAULT_MINUTES) => {
      if (ctx.principal.kind !== 'user') {
        // API keys and impersonation cannot re-authenticate; the action is a user's alone.
        throw new AppError({
          status: 403,
          code: 'forbidden',
          detail: 'step-up needs a user session',
        });
      }
      const verifiedAt = ctx.principal.mfaVerifiedAt;
      const limit = now().getTime() - maxAgeMinutes * 60_000;
      if (!verifiedAt || verifiedAt.getTime() < limit) {
        throw new AppError({ status: 403, code: 'step_up_required' });
      }
    };
  }

  app.addHook('onRequest', async (request: FastifyRequest) => {
    const route = request.routeOptions.url;
    if (!route || !SCOPED_PREFIXES.some((prefix) => route.startsWith(prefix))) return;
    const routeConfig = request.routeOptions.config;
    const sessions = app.sessions;

    if (routeConfig.tenant === false) {
      if (routeConfig.public) return;
      if (!sessions || !(await anyLiveSession(request, sessions))) {
        throw new AppError({ status: 401, code: 'unauthorized' });
      }
      return;
    }

    const ctx = request.ctx;
    rejectKeysInQuery(request, config.SECURITY_API_KEY_PREFIX);

    let resolved: ResolvedPrincipal | null = null;
    const authorization = request.headers.authorization;
    if (authorization?.toLowerCase().startsWith('bearer ')) {
      const fullKey = authorization.slice(7).trim();
      const parsed = parseApiKey(fullKey, config.SECURITY_API_KEY_PREFIX);
      if (!parsed) {
        throw new AppError({ status: 401, code: 'unauthorized', detail: 'invalid API key' });
      }
      resolved = await resolveApiKey(request, ctx, fullKey, parsed.slug);
    } else if (sessions) {
      const token = request.cookies[sessionCookieName(app.cookies, ctx.tenant.slug)];
      if (token) resolved = await resolveSession(ctx, sessions, token);
    }

    if (resolved) {
      install(ctx, resolved);
      const principal = resolved.principal;
      request.log = ctx.log = ctx.log.child({
        principalType: principal.kind,
        principalId:
          principal.kind === 'user' || principal.kind === 'api_key'
            ? principal.id
            : principal.kind === 'impersonation'
              ? principal.platformUserId
              : undefined,
      });
      const session = resolved.session;
      if (session && !isMfaAllowed(route)) {
        if (session.state === 'pending_mfa') {
          throw new AppError({ status: 403, code: 'mfa_required' });
        }
        if (session.mfaVerifiedAt === null) {
          const policy = await mfaPolicy(ctx);
          const forced =
            policy === 'required_all' ||
            (policy === 'required_admins' && isAdminGrant(ctx.permissions));
          if (forced) throw new AppError({ status: 403, code: 'mfa_enrollment_required' });
        }
      }
    }

    if (routeConfig.public) return;
    if (ctx.principal.kind === 'anonymous') {
      throw new AppError({ status: 401, code: 'unauthorized' });
    }
    if (typeof routeConfig.permission === 'string') ctx.require(routeConfig.permission);
  });
};

export default fp(authPlugin, { name: 'auth', dependencies: ['ctx', '@fastify/cookie'] });
