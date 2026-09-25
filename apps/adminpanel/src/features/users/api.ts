/** Typed calls of `/v1/users` and `/v1/invitations` (spec §11.1). */
import { queryOptions } from '@tanstack/react-query';

import type { components } from '@mjolnir/api-client';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

import { sendMultipart } from '../files/api.js';

export type User = components['schemas']['UserWithRoles'];
export type UserStatus = User['status'];
export type Invitation = components['schemas']['Invitation'];
export type Avatar = components['schemas']['Avatar'];

/** Multipart body of an avatar upload (`PUT …/avatar`). */
export function avatarForm(file: File): FormData {
  const form = new FormData();
  form.append('file', file, file.name);
  return form;
}

export interface UserFilters {
  q?: string | undefined;
  status?: UserStatus | undefined;
  cursor?: string | undefined;
}

export const userKeys = {
  all: ['users'] as const,
  list: (filters: UserFilters) => ['users', 'list', filters] as const,
  detail: (id: string) => ['users', 'detail', id] as const,
  sessions: (id: string) => ['users', 'sessions', id] as const,
  invitations: ['invitations'] as const,
};

export function usersQuery(filters: UserFilters) {
  return queryOptions({
    queryKey: userKeys.list(filters),
    queryFn: () =>
      request(
        api.GET('/v1/users', {
          params: {
            query: {
              limit: 50,
              ...(filters.q ? { q: filters.q } : {}),
              ...(filters.status ? { status: filters.status } : {}),
              ...(filters.cursor ? { cursor: filters.cursor } : {}),
            },
          },
        }),
      ),
  });
}

export function userQuery(id: string) {
  return queryOptions({
    queryKey: userKeys.detail(id),
    queryFn: () => request(api.GET('/v1/users/{id}', { params: { path: { id } } })),
  });
}

export function userSessionsQuery(id: string) {
  return queryOptions({
    queryKey: userKeys.sessions(id),
    queryFn: () => request(api.GET('/v1/users/{id}/sessions', { params: { path: { id } } })),
  });
}

export function invitationsQuery() {
  return queryOptions({
    queryKey: userKeys.invitations,
    queryFn: () => request(api.GET('/v1/invitations')),
  });
}

export interface UserPatch {
  name?: string;
  status?: 'active' | 'disabled';
  roles?: string[];
}

export const usersApi = {
  update: (id: string, body: UserPatch) =>
    request(api.PATCH('/v1/users/{id}', { params: { path: { id } }, body })),
  logout: (id: string) => request(api.POST('/v1/users/{id}/logout', { params: { path: { id } } })),
  revokeSession: (id: string, sessionId: string) =>
    request(
      api.DELETE('/v1/users/{id}/sessions/{sessionId}', {
        params: { path: { id, sessionId } },
      }),
    ),
  invite: (body: { email: string; roleId: string }) =>
    request(api.POST('/v1/invitations', { body })),
  setAvatar: (id: string, file: File) =>
    sendMultipart<Avatar>('PUT', `/v1/users/${encodeURIComponent(id)}/avatar`, avatarForm(file)),
  removeAvatar: (id: string) =>
    request(api.DELETE('/v1/users/{id}/avatar', { params: { path: { id } } })),
  revokeInvitation: (id: string) =>
    request(api.DELETE('/v1/invitations/{id}', { params: { path: { id } } })),
};
