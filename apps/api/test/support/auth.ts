/**
 * Session helpers for integration tests: log in through the real `/auth/login` route and replay
 * the cookie on later requests, with the CSRF header every state-changing call needs.
 */
import type { InjectOptions, LightMyRequestResponse } from 'fastify';

import type { TestApp } from './app.js';
import { sessionCookieName } from '../../src/lib/cookies.js';
import { REQUESTED_WITH_HEADER, REQUESTED_WITH_VALUE } from '../../src/plugins/security.js';

export interface Agent {
  /** Tenant slug the session belongs to (also sent as `X-Tenant`). */
  slug: string;
  /** `name=value` of the session cookie, or `''` for an anonymous agent. */
  cookie: string;
  /** `Authorization` value for API-key agents. */
  authorization?: string;
}

export interface CallOptions {
  method?: InjectOptions['method'];
  url: string;
  payload?: unknown;
  headers?: Record<string, string>;
  remoteAddress?: string;
}

/** Performs a request as the agent (cookie or bearer key, tenant hint, CSRF header). */
export async function call(
  t: TestApp,
  agent: Agent,
  options: CallOptions,
): Promise<LightMyRequestResponse> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    'x-tenant': agent.slug,
    ...(method !== 'GET' && method !== 'HEAD'
      ? { [REQUESTED_WITH_HEADER]: REQUESTED_WITH_VALUE }
      : {}),
    ...(agent.cookie ? { cookie: agent.cookie } : {}),
    ...(agent.authorization ? { authorization: agent.authorization } : {}),
    ...options.headers,
  };
  return t.app.inject({
    method,
    url: options.url,
    headers,
    ...(options.payload !== undefined ? { payload: options.payload as object } : {}),
    ...(options.remoteAddress ? { remoteAddress: options.remoteAddress } : {}),
  });
}

export function anonymous(slug = 'admin'): Agent {
  return { slug, cookie: '' };
}

export function bearer(key: string, slug = 'admin'): Agent {
  return { slug, cookie: '', authorization: `Bearer ${key}` };
}

/** The session cookie a response set, as a `name=value` pair (or `''` when none). */
export function cookieOf(t: TestApp, res: LightMyRequestResponse, slug: string): string {
  const name = sessionCookieName(t.app.cookies, slug);
  const found = res.cookies.find((cookie) => cookie.name === name);
  return found && found.value ? `${name}=${found.value}` : '';
}

/** Logs in and returns an agent bound to the new session; the login response is exposed too. */
export async function login(
  t: TestApp,
  credentials: { email: string; password: string },
  slug = 'admin',
): Promise<Agent & { response: LightMyRequestResponse }> {
  const response = await call(t, anonymous(slug), {
    method: 'POST',
    url: '/auth/login',
    payload: credentials,
  });
  if (response.statusCode !== 200) {
    throw new Error(`login failed with ${response.statusCode}: ${response.body}`);
  }
  return { slug, cookie: cookieOf(t, response, slug), response };
}

export async function asOwner(
  t: TestApp,
  slug = 'admin',
  credentials: { email: string; password: string } = t.owners[slug] ?? t.owner,
): Promise<Agent> {
  const agent = await login(t, credentials, slug);
  return { slug: agent.slug, cookie: agent.cookie };
}

/** Marks the session as recently stepped up (password re-entry). */
export async function stepUp(t: TestApp, agent: Agent, password: string): Promise<Agent> {
  const res = await call(t, agent, { method: 'POST', url: '/auth/reauth', payload: { password } });
  if (res.statusCode !== 200) throw new Error(`reauth failed with ${res.statusCode}: ${res.body}`);
  return { ...agent, cookie: cookieOf(t, res, agent.slug) || agent.cookie };
}

/**
 * Invites `email` with the role, accepts the invitation from the captured email and returns the
 * new user's credentials and id.
 */
export async function inviteAndAccept(
  t: TestApp,
  owner: Agent,
  input: { email: string; roleKey: string; name?: string; password?: string },
): Promise<{ id: string; email: string; password: string }> {
  const roles = await call(t, owner, { url: '/v1/roles' });
  const role = (roles.json() as { id: string; key: string }[]).find((r) => r.key === input.roleKey);
  if (!role) throw new Error(`role ${input.roleKey} not found`);
  const invited = await call(t, owner, {
    method: 'POST',
    url: '/v1/invitations',
    payload: { email: input.email, roleId: role.id },
  });
  if (invited.statusCode !== 201) throw new Error(`invite failed: ${invited.body}`);
  const email = t.mailer.sent.at(-1);
  const token = email ? new URL(linkIn(email.text)).searchParams.get('token') : null;
  if (!token) throw new Error('invitation email carries no token');
  const password = input.password ?? `Str0ng-${input.email}-pass`;
  const accepted = await call(t, anonymous(owner.slug), {
    method: 'POST',
    url: '/auth/invitations/accept',
    payload: { token, name: input.name ?? input.email, password },
  });
  if (accepted.statusCode !== 204) throw new Error(`accept failed: ${accepted.body}`);
  const users = await call(t, owner, { url: `/v1/users?q=${encodeURIComponent(input.email)}` });
  const user = (users.json() as { items: { id: string; email: string }[] }).items.find(
    (item) => item.email === input.email.toLowerCase(),
  );
  if (!user) throw new Error('accepted user not listed');
  return { id: user.id, email: input.email.toLowerCase(), password };
}

/** The first `http(s)://` link in a plain-text email. */
export function linkIn(text: string): string {
  const match = /https?:\/\/\S+/.exec(text);
  if (!match) throw new Error('no link in email');
  return match[0];
}

/** The six-digit code in an OTP email. */
export function codeIn(text: string): string {
  const match = /\b(\d{6})\b/.exec(text);
  if (!match) throw new Error('no code in email');
  return match[1] ?? '';
}
