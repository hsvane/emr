/**
 * User management (spec §11.1): listing, detail, profile and status edits, role assignment by
 * key, force logout. The last active `owner` cannot be disabled or demoted (`last_owner`);
 * disabling a user revokes their sessions; every change is audited with `before`/`after` and
 * invalidates the permission cache of the user.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';

import type {
  ListUsersQuery,
  SessionSummary,
  UpdateUserBody,
  UserWithRoles,
} from '@mjolnir/schemas';

import { avatarUrlOf, avatarUrls } from './avatar.js';
import { listActiveOwnerIds, listUsers } from './repository.js';
import type { RequestContext } from '../../lib/context.js';
import { cursorCodec, type CursorCodec } from '../../lib/cursor.js';
import { invalidatePermissions } from '../../lib/permissions.js';
import { AppError } from '../../lib/problem.js';
import { iso, isoOrNull } from '../../lib/schemas.js';
import { findUserById, toUser, updateUser, type UserRow } from '../auth/repository.js';
import type { UrlDeps } from '../files/service.js';
import {
  findRolesByKeys,
  listUserRoleKeys,
  replaceUserRoles,
  roleKeysByUser,
} from '../roles/repository.js';

interface UserCursor extends Record<string, string> {
  createdAt: string;
  id: string;
}

const isUserCursor = (value: unknown): value is UserCursor =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as UserCursor).createdAt === 'string' &&
  typeof (value as UserCursor).id === 'string' &&
  !Number.isNaN(Date.parse((value as UserCursor).createdAt));

export function usersCursor(secret: string): CursorCodec {
  return cursorCodec(secret, 'users');
}

const withRoles = (row: UserRow, roles: string[], avatarUrl: string | null): UserWithRoles => ({
  ...toUser(row, avatarUrl),
  roles,
});

async function userOr404(ctx: RequestContext, id: string): Promise<UserRow> {
  const user = await findUserById(ctx.db.read, id);
  if (!user) throw new AppError({ status: 404, code: 'not_found' });
  return user;
}

export async function list(
  request: FastifyRequest,
  codec: CursorCodec,
  urls: UrlDeps,
  query: ListUsersQuery,
): Promise<{ items: UserWithRoles[]; nextCursor: string | null }> {
  const db = request.ctx.db.read;
  const limit = query.limit ?? 50;
  const after = query.cursor !== undefined ? codec.decode(query.cursor, isUserCursor) : null;
  const page = await listUsers(
    db,
    query,
    limit,
    after ? { createdAt: new Date(after.createdAt), id: after.id } : null,
  );
  const roles = await roleKeysByUser(
    db,
    page.rows.map((row) => row.id),
  );
  const avatars = await avatarUrls(request.ctx, urls, page.rows);
  return {
    items: page.rows.map((row) =>
      withRoles(row, roles.get(row.id) ?? [], avatars.get(row.id) ?? null),
    ),
    nextCursor: page.next
      ? codec.encode({ createdAt: page.next.createdAt.toISOString(), id: page.next.id })
      : null,
  };
}

export async function get(
  request: FastifyRequest,
  urls: UrlDeps,
  id: string,
): Promise<UserWithRoles> {
  const ctx = request.ctx;
  const user = await userOr404(ctx, id);
  return withRoles(
    user,
    await listUserRoleKeys(ctx.db.read, user.id),
    await avatarUrlOf(ctx, urls, user),
  );
}

/** Throws `last_owner` when `change` would leave the tenant without an active owner. */
async function assertNotLastOwner(
  ctx: RequestContext,
  user: UserRow,
  currentRoles: string[],
  change: { status?: string; roles?: string[] },
): Promise<void> {
  const isOwner = currentRoles.includes('owner');
  if (!isOwner || user.status !== 'active') return;
  const staysOwner = change.roles === undefined || change.roles.includes('owner');
  const staysActive = change.status === undefined || change.status === 'active';
  if (staysOwner && staysActive) return;
  const owners = await listActiveOwnerIds(ctx.db.write);
  if (owners.length <= 1) throw new AppError({ status: 409, code: 'last_owner' });
}

export async function update(
  app: FastifyInstance,
  request: FastifyRequest,
  urls: UrlDeps,
  id: string,
  body: UpdateUserBody,
): Promise<UserWithRoles> {
  const ctx = request.ctx;
  const user = await userOr404(ctx, id);
  const currentRoles = await listUserRoleKeys(ctx.db.read, user.id);
  // The URL is signed per call, so it stays out of the audited before/after.
  const avatarUrl = await avatarUrlOf(ctx, urls, user);
  const before = withRoles(user, currentRoles, null);

  let roleIds: string[] | undefined;
  if (body.roles !== undefined) {
    const keys = [...new Set(body.roles)];
    const rows = await findRolesByKeys(ctx.db.read, keys);
    const missing = keys.filter((key) => !rows.some((row) => row.key === key));
    if (missing.length > 0) {
      throw new AppError({
        status: 422,
        code: 'validation_failed',
        errors: missing.map((key) => ({ path: '/body/roles', code: 'unknown_role', message: key })),
      });
    }
    roleIds = rows.map((row) => row.id);
  }
  if (body.status === 'disabled' && ctx.principal.kind === 'user' && ctx.principal.id === user.id) {
    throw new AppError({ status: 409, code: 'conflict', detail: 'you cannot disable yourself' });
  }
  await assertNotLastOwner(ctx, user, currentRoles, body);

  const after = await ctx.db.transaction(async (tx) => {
    const patch: Parameters<typeof updateUser>[2] = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.locale !== undefined) patch.locale = body.locale;
    if (body.timezone !== undefined) patch.timezone = body.timezone;
    if (body.status !== undefined && user.status !== 'invited') patch.status = body.status;
    if (Object.keys(patch).length > 0) await updateUser(tx, user.id, patch);
    if (roleIds !== undefined) await replaceUserRoles(tx, user.id, roleIds);
    const updated = (await findUserById(tx, user.id)) ?? user;
    const result = withRoles(
      updated,
      body.roles !== undefined ? [...new Set(body.roles)].sort() : currentRoles,
      null,
    );
    await ctx.audit({
      action: 'users.update',
      entityType: 'user',
      entityId: user.id,
      before,
      after: result,
    });
    return result;
  });

  await invalidatePermissions(ctx.cache, ctx.tenant.id, user.id);
  if (body.status === 'disabled' && app.sessions) {
    await app.sessions.deleteByUser(ctx.tenant.id, user.id);
  }
  return { ...after, avatarUrl };
}

/** Revokes every session of the user (spec §11.1 "force logout"). */
export async function forceLogout(
  app: FastifyInstance,
  request: FastifyRequest,
  id: string,
): Promise<void> {
  const ctx = request.ctx;
  const user = await userOr404(ctx, id);
  const revoked = app.sessions ? await app.sessions.deleteByUser(ctx.tenant.id, user.id) : 0;
  await ctx.audit({
    action: 'users.force_logout',
    entityType: 'user',
    entityId: user.id,
    after: { revoked },
  });
}

/** Active sessions of the user, newest activity first (spec §11.1); the caller's own is flagged. */
export async function listUserSessions(
  app: FastifyInstance,
  request: FastifyRequest,
  id: string,
): Promise<SessionSummary[]> {
  const ctx = request.ctx;
  const user = await userOr404(ctx, id);
  if (!app.sessions) return [];
  const own = ctx.principal.kind === 'user' ? ctx.principal.sessionId : null;
  const rows = await app.sessions.listByUser(ctx.tenant.id, user.id);
  return rows
    .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime())
    .map((row) => ({
      id: row.id,
      state: row.state,
      mfaVerifiedAt: isoOrNull(row.mfaVerifiedAt),
      createdAt: iso(row.createdAt),
      lastSeenAt: iso(row.lastSeenAt),
      idleExpiresAt: iso(row.idleExpiresAt),
      absoluteExpiresAt: iso(row.absoluteExpiresAt),
      ip: row.ip,
      userAgent: row.userAgent,
      current: row.id === own,
    }));
}

/** Signs the user out of one device. A session of another user or tenant is a 404. */
export async function revokeUserSession(
  app: FastifyInstance,
  request: FastifyRequest,
  id: string,
  sessionId: string,
): Promise<void> {
  const ctx = request.ctx;
  const user = await userOr404(ctx, id);
  const store = app.sessions;
  const session = store ? await store.get(sessionId) : null;
  if (!store || !session || session.tenantId !== ctx.tenant.id || session.userId !== user.id) {
    throw new AppError({ status: 404, code: 'not_found' });
  }
  await store.delete(session.id);
  await ctx.audit({
    action: 'users.session_revoke',
    entityType: 'user',
    entityId: user.id,
    after: { sessionId: session.id },
  });
}
