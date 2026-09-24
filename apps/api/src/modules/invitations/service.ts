/**
 * Invitations (spec §9.3, §11.1): an admin invites an address with a role; the email carries a
 * signed one-time link bound to the tenant; accepting it creates the user (verified email,
 * password checked against the policy) and assigns the role.
 */
import type { FastifyRequest } from 'fastify';

import { hashPassword, sha256 } from '@mjolnir/crypto';
import type {
  AcceptInvitationBody,
  CreateInvitationBody,
  InspectInvitationBody,
  Invitation,
} from '@mjolnir/schemas';

import {
  acceptInvitationRow,
  deleteInvitation,
  findInvitationById,
  findPendingInvitationByEmail,
  findUsableInvitation,
  insertInvitation,
  listInvitations as listRows,
  toInvitation,
} from './repository.js';
import { AppError } from '../../lib/problem.js';
import { linkCodec, type LinkCodec } from '../../lib/signed-link.js';
import { panelLink } from '../../lib/urls.js';
import { findUserByEmail, normalizeEmail } from '../auth/repository.js';
import { assertPasswordAllowed, type AuthDeps } from '../auth/service.js';
import type { EmailSendPayload } from '../email/jobs.js';
import { assignRole, findRoleById } from '../roles/repository.js';
import { insertUser } from '../users/repository.js';

export const INVITATION_DAYS = 7;

export function invitationLinks(secret: string): LinkCodec {
  return linkCodec(secret, 'invitation');
}

export async function listInvitations(request: FastifyRequest): Promise<Invitation[]> {
  return (await listRows(request.ctx.db.read)).map(toInvitation);
}

export async function createInvitation(
  deps: AuthDeps,
  request: FastifyRequest,
  body: CreateInvitationBody,
): Promise<Invitation> {
  const ctx = request.ctx;
  const email = normalizeEmail(body.email);
  const role = await findRoleById(ctx.db.read, body.roleId);
  if (!role) {
    throw new AppError({
      status: 422,
      code: 'validation_failed',
      errors: [{ path: '/body/roleId', code: 'unknown_role', message: body.roleId }],
    });
  }
  if (await findUserByEmail(ctx.db.write, email)) {
    throw new AppError({ status: 409, code: 'conflict', detail: 'a user with this email exists' });
  }
  const now = new Date();
  if (await findPendingInvitationByEmail(ctx.db.write, email, now)) {
    throw new AppError({ status: 409, code: 'conflict', detail: 'an invitation is pending' });
  }
  const { token, secret } = invitationLinks(deps.config.SECURITY_STATE_SECRET).issue(ctx.tenant.id);
  const row = await ctx.db.transaction(async (tx) => {
    const inserted = await insertInvitation(tx, {
      email,
      roleId: role.id,
      tokenHash: sha256(secret),
      invitedBy: ctx.principal.kind === 'user' ? ctx.principal.id : null,
      expiresAt: new Date(now.getTime() + INVITATION_DAYS * 86_400_000),
    });
    await ctx.audit({
      action: 'invitations.create',
      entityType: 'invitation',
      entityId: inserted.id,
      after: toInvitation(inserted),
    });
    return inserted;
  });
  // The invitee has no locale yet: the tenant's default (spec §15.1), not the inviter's.
  const locale = (await ctx.settings.get<string | null>('general.default_locale')) ?? ctx.locale;
  // Delivered off the request path (spec §11.6); the row is committed, so a retry is safe.
  const payload: EmailSendPayload = {
    to: email,
    template: 'invitation',
    locale,
    params: {
      days: INVITATION_DAYS,
      link: panelLink(deps.config, ctx.tenant, '/accept-invitation', { token }),
    },
  };
  await ctx.jobs.enqueue('email.send', payload);
  return toInvitation(row);
}

export async function revokeInvitation(request: FastifyRequest, id: string): Promise<void> {
  const ctx = request.ctx;
  const row = await findInvitationById(ctx.db.read, id);
  if (!row) throw new AppError({ status: 404, code: 'not_found' });
  if (row.acceptedAt)
    throw new AppError({ status: 409, code: 'conflict', detail: 'already accepted' });
  await ctx.db.transaction(async (tx) => {
    await deleteInvitation(tx, row.id);
    await ctx.audit({
      action: 'invitations.delete',
      entityType: 'invitation',
      entityId: row.id,
      before: toInvitation(row),
    });
  });
}

/** Public: tells the accept page whether the link is still usable, without consuming it. */
export async function inspectInvitation(
  deps: AuthDeps,
  request: FastifyRequest,
  body: InspectInvitationBody,
): Promise<{ email: string }> {
  const ctx = request.ctx;
  const parsed = invitationLinks(deps.config.SECURITY_STATE_SECRET).parse(
    body.token,
    ctx.tenant.id,
  );
  if (!parsed) throw new AppError({ status: 401, code: 'invalid_token' });
  const invitation = await findUsableInvitation(ctx.db.read, sha256(parsed.secret), new Date());
  if (!invitation) throw new AppError({ status: 401, code: 'invalid_token' });
  return { email: invitation.email };
}

/** Public: consumes the link, creates the user and assigns the invited role. */
export async function acceptInvitation(
  deps: AuthDeps,
  request: FastifyRequest,
  body: AcceptInvitationBody,
): Promise<void> {
  const ctx = request.ctx;
  const parsed = invitationLinks(deps.config.SECURITY_STATE_SECRET).parse(
    body.token,
    ctx.tenant.id,
  );
  if (!parsed) throw new AppError({ status: 401, code: 'invalid_token' });
  const now = new Date();
  const invitation = await findUsableInvitation(ctx.db.write, sha256(parsed.secret), now);
  if (!invitation) throw new AppError({ status: 401, code: 'invalid_token' });
  if (await findUserByEmail(ctx.db.write, invitation.email)) {
    throw new AppError({ status: 409, code: 'conflict', detail: 'a user with this email exists' });
  }
  assertPasswordAllowed(ctx, body.password, invitation.email);
  const passwordHash = await hashPassword(body.password);
  await ctx.db.transaction(async (tx) => {
    if (!(await acceptInvitationRow(tx, invitation.id, now))) {
      throw new AppError({ status: 401, code: 'invalid_token' });
    }
    const user = await insertUser(tx, {
      email: invitation.email,
      name: body.name,
      passwordHash,
      locale: null,
      timezone: null,
      status: 'active',
      emailVerifiedAt: now,
    });
    await assignRole(tx, user.id, invitation.roleId);
    ctx.principal = { kind: 'user', id: user.id, sessionId: '', roles: [], mfaVerifiedAt: null };
    await ctx.audit({
      action: 'auth.invitation.accept',
      entityType: 'user',
      entityId: user.id,
      after: { invitationId: invitation.id, roleId: invitation.roleId },
    });
  });
}
