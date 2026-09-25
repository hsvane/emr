/** Typed calls of the `/auth/*` routes (spec §9.1–§9.5) and the `me` query. */
import { queryOptions } from '@tanstack/react-query';

import type { components } from '@mjolnir/api-client';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

import { sendMultipart } from '../files/api.js';
import { avatarForm, type Avatar } from '../users/api.js';

export type Me = components['schemas']['Me'];
export type MfaMethod = components['schemas']['MfaMethod'];
export type MfaMethodType = MfaMethod['type'];
export type SessionSummary = components['schemas']['SessionSummary'];
export type LoginResponse = components['schemas']['LoginResponse'];

export const authKeys = {
  me: ['auth', 'me'] as const,
  mfaMethods: ['auth', 'mfa', 'methods'] as const,
  sessions: ['auth', 'sessions'] as const,
};

export function meQuery() {
  return queryOptions({
    queryKey: authKeys.me,
    queryFn: () => request(api.GET('/auth/me')),
    staleTime: 60_000,
    retry: false,
  });
}

export function mfaMethodsQuery() {
  return queryOptions({
    queryKey: authKeys.mfaMethods,
    queryFn: () => request(api.GET('/auth/mfa/methods')),
  });
}

export function sessionsQuery() {
  return queryOptions({
    queryKey: authKeys.sessions,
    queryFn: () => request(api.GET('/auth/sessions')),
  });
}

export const authApi = {
  login: (body: { email: string; password: string }) => request(api.POST('/auth/login', { body })),
  logout: () => request(api.POST('/auth/logout')),
  reauth: (password: string) => request(api.POST('/auth/reauth', { body: { password } })),
  updateProfile: (body: { name?: string; locale?: string | null; timezone?: string | null }) =>
    request(api.PATCH('/auth/me', { body })),
  setAvatar: (file: File) => sendMultipart<Avatar>('PUT', '/auth/me/avatar', avatarForm(file)),
  removeAvatar: () => request(api.DELETE('/auth/me/avatar')),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    request(api.POST('/auth/password/change', { body })),
  forgotPassword: (email: string) =>
    request(api.POST('/auth/password/forgot', { body: { email } })),
  resetPassword: (body: { token: string; password: string }) =>
    request(api.POST('/auth/password/reset', { body })),
  inspectInvitation: (token: string) =>
    request(api.POST('/auth/invitations/inspect', { body: { token } })),
  acceptInvitation: (body: { token: string; name: string; password: string }) =>
    request(api.POST('/auth/invitations/accept', { body })),
  challenge: (methodId: string) => request(api.POST('/auth/mfa/challenge', { body: { methodId } })),
  verify: (body: { methodId?: string; code?: string; recoveryCode?: string }) =>
    request(api.POST('/auth/mfa/verify', { body })),
  enrol: (body: { type: MfaMethodType; destination?: string }) =>
    request(api.POST('/auth/mfa/methods', { body })),
  removeMethod: (id: string) =>
    request(api.DELETE('/auth/mfa/methods/{id}', { params: { path: { id } } })),
  regenerateRecoveryCodes: () => request(api.POST('/auth/mfa/recovery-codes')),
  revokeSession: (id: string) =>
    request(api.DELETE('/auth/sessions/{id}', { params: { path: { id } } })),
};
