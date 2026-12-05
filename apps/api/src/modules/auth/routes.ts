/**
 * `/auth/*` (spec §9.1–§9.5, §10.1): login, logout, the current principal, re-authentication,
 * password change and reset, MFA challenge, verification, enrolment and recovery codes, the
 * user's own sessions and invitation acceptance. Every route is public or `session: true`; the
 * auth plugin lets `pending_mfa` sessions reach only `/auth/mfa/*`, `/auth/logout` and
 * `/auth/me`.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import {
  AcceptInvitationBody,
  ChangePasswordBody,
  EnrollMfaBody,
  EnrollMfaResponse,
  ForgotPasswordBody,
  InspectInvitationBody,
  InvitationPreview,
  Id,
  LoginBody,
  LoginResponse,
  Me,
  MfaChallengeBody,
  MfaChallengeResponse,
  MfaMethod,
  MfaVerifyBody,
  MfaVerifyResponse,
  ReauthBody,
  RecoveryCodesResponse,
  ResetPasswordBody,
  SessionSummary,
  UpdateProfileBody,
} from '@mjolnir/schemas';

import {
  authDeps,
  challenge,
  changePassword,
  enrol,
  forgotPassword,
  listMethods,
  listSessions,
  login,
  logout,
  me,
  reauth,
  regenerateRecoveryCodes,
  removeMethod,
  resetPassword,
  revokeSession,
  updateProfile,
  verify,
} from './service.js';
import { errorResponses, NoContent, ref } from '../../lib/schemas.js';
import { RATE_LIMITS } from '../../plugins/rate-limit.js';
import { acceptInvitation, inspectInvitation } from '../invitations/service.js';

const IdParams = Type.Object({ id: Id });

const authRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.addSchema(LoginResponse);
  app.addSchema(Me);
  app.addSchema(InvitationPreview);

  // --- login / logout / me ------------------------------------------------------------------

  app.post(
    '/auth/login',
    {
      config: { public: true, rateLimit: { max: RATE_LIMITS.auth, timeWindow: 60_000 } },
      schema: {
        tags: ['auth'],
        summary: 'Log in with email and password',
        body: LoginBody,
        response: { 200: ref(LoginResponse), ...errorResponses },
      },
    },
    async (request, reply) => login(authDeps(app), request, reply, request.body),
  );

  app.post(
    '/auth/logout',
    {
      config: { session: true },
      schema: {
        tags: ['auth'],
        summary: 'End the current session',
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await logout(authDeps(app), request, reply);
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/auth/me',
    {
      config: { session: true },
      schema: {
        tags: ['auth'],
        summary: 'The current user, tenant, permissions and session',
        response: { 200: ref(Me), ...errorResponses },
      },
    },
    async (request) => me(authDeps(app), request),
  );

  app.patch(
    '/auth/me',
    {
      config: { session: true },
      schema: {
        tags: ['auth'],
        summary: 'Update the current user profile',
        body: UpdateProfileBody,
        response: { 200: ref(Me), ...errorResponses },
      },
    },
    async (request) => {
      await updateProfile(request, request.body);
      return me(authDeps(app), request);
    },
  );

  app.post(
    '/auth/reauth',
    {
      config: { session: true, rateLimit: { max: 10, timeWindow: 60_000 } },
      schema: {
        tags: ['auth'],
        summary: 'Re-authenticate with the password (step-up)',
        body: ReauthBody,
        response: {
          200: Type.Object({ state: Type.String(), mfaVerifiedAt: Type.String() }),
          ...errorResponses,
        },
      },
    },
    async (request, reply) => reauth(authDeps(app), request, reply, request.body.password),
  );

  // --- passwords ----------------------------------------------------------------------------

  app.post(
    '/auth/password/change',
    {
      config: { session: true },
      schema: {
        tags: ['auth'],
        summary: 'Change the current password; other sessions are revoked',
        body: ChangePasswordBody,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await changePassword(authDeps(app), request, request.body);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/auth/password/forgot',
    {
      config: { public: true, rateLimit: { max: 10, timeWindow: 60_000 } },
      schema: {
        tags: ['auth'],
        summary: 'Send a password-reset link; always answers 202',
        body: ForgotPasswordBody,
        response: { 202: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await forgotPassword(authDeps(app), request, request.body.email);
      return reply.code(202).send(null);
    },
  );

  app.post(
    '/auth/password/reset',
    {
      config: { public: true, rateLimit: { max: 10, timeWindow: 60_000 } },
      schema: {
        tags: ['auth'],
        summary: 'Set a new password with a reset token; every session is revoked',
        body: ResetPasswordBody,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await resetPassword(authDeps(app), request, request.body);
      return reply.code(204).send(null);
    },
  );

  // --- invitations --------------------------------------------------------------------------

  app.post(
    '/auth/invitations/inspect',
    {
      config: { public: true, rateLimit: { max: 30, timeWindow: 60_000 } },
      schema: {
        tags: ['auth'],
        summary: 'Check that an invitation link is still usable, without consuming it',
        body: InspectInvitationBody,
        response: { 200: ref(InvitationPreview), ...errorResponses },
      },
    },
    async (request) => inspectInvitation(authDeps(app), request, request.body),
  );

  app.post(
    '/auth/invitations/accept',
    {
      config: { public: true, rateLimit: { max: 10, timeWindow: 60_000 } },
      schema: {
        tags: ['auth'],
        summary: 'Accept an invitation: sets the password and activates the account',
        body: AcceptInvitationBody,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await acceptInvitation(authDeps(app), request, request.body);
      return reply.code(204).send(null);
    },
  );

  // --- MFA ----------------------------------------------------------------------------------

  app.post(
    '/auth/mfa/challenge',
    {
      config: { session: true, rateLimit: { max: 10, timeWindow: 60_000 } },
      schema: {
        tags: ['auth'],
        summary: 'Send a one-time code for an email or WhatsApp method',
        body: MfaChallengeBody,
        response: { 200: MfaChallengeResponse, ...errorResponses },
      },
    },
    async (request) => challenge(authDeps(app), request, request.body.methodId),
  );

  app.post(
    '/auth/mfa/verify',
    {
      config: { session: true, rateLimit: { max: 10, timeWindow: 60_000 } },
      schema: {
        tags: ['auth'],
        summary: 'Verify a code or a recovery code',
        body: MfaVerifyBody,
        response: { 200: MfaVerifyResponse, ...errorResponses },
      },
    },
    async (request, reply) => verify(authDeps(app), request, reply, request.body),
  );

  app.get(
    '/auth/mfa/methods',
    {
      config: { session: true },
      schema: {
        tags: ['auth'],
        summary: 'The current user MFA methods',
        response: { 200: Type.Array(ref(MfaMethod)), ...errorResponses },
      },
    },
    async (request) => listMethods(request),
  );

  app.post(
    '/auth/mfa/methods',
    {
      config: { session: true },
      schema: {
        tags: ['auth'],
        summary: 'Start enrolling an MFA method',
        body: EnrollMfaBody,
        response: { 200: EnrollMfaResponse, ...errorResponses },
      },
    },
    async (request) => enrol(authDeps(app), request, request.body),
  );

  app.delete(
    '/auth/mfa/methods/:id',
    {
      config: { session: true },
      schema: {
        tags: ['auth'],
        summary: 'Remove an MFA method (step-up)',
        params: IdParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await removeMethod(request, request.params.id);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/auth/mfa/recovery-codes',
    {
      config: { session: true },
      schema: {
        tags: ['auth'],
        summary: 'Regenerate the recovery codes (step-up)',
        response: { 200: RecoveryCodesResponse, ...errorResponses },
      },
    },
    async (request) => ({ codes: await regenerateRecoveryCodes(request) }),
  );

  // --- sessions -----------------------------------------------------------------------------

  app.get(
    '/auth/sessions',
    {
      config: { session: true },
      schema: {
        tags: ['auth'],
        summary: 'The current user sessions',
        response: { 200: Type.Array(ref(SessionSummary)), ...errorResponses },
      },
    },
    async (request) => listSessions(authDeps(app), request),
  );

  app.delete(
    '/auth/sessions/:id',
    {
      config: { session: true },
      schema: {
        tags: ['auth'],
        summary: 'Revoke one of the current user sessions',
        params: IdParams,
        response: { 204: NoContent, ...errorResponses },
      },
    },
    async (request, reply) => {
      await revokeSession(authDeps(app), request, reply, request.params.id);
      return reply.code(204).send(null);
    },
  );
};

export default authRoutes;
