/**
 * Settings reads and writes (spec §11.4). Tenant settings are visible with `settings.read`; the
 * `platform` scope only exists in the system tenant. Writes check the key's own permission,
 * validate against the declared schema, encrypt secrets, audit (secrets as `[redacted]`), drop
 * the cache entry and, for `perf.*`, refresh the process snapshot (§17.5).
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';

import { Value } from '@sinclair/typebox/value';
import type { FastifyRequest } from 'fastify';

import {
  RUNTIME_SETTINGS,
  allSettings,
  getSetting,
  type SettingDefinition,
} from '@mjolnir/schemas';

import type { SettingView, UpdateSettingBody } from './schemas.js';
import type { RequestContext } from '../../lib/context.js';
import { endImpersonation } from '../../lib/impersonation.js';
import { refreshPlatformConfig } from '../../lib/platform-config.js';
import { AppError, type FieldError } from '../../lib/problem.js';
import { isPublicAddress } from '../../lib/safe-fetch.js';
import { isoOrNull } from '../../lib/schemas.js';
import {
  definitionOf,
  encodeStoredValue,
  maskValue,
  readAllSettings,
  readSetting,
  REDACTED,
  deleteSetting,
  upsertSetting,
  validateSettingValue,
  type StoredSetting,
} from '../../lib/settings.js';

const PLATFORM_SECRET_KEYS = new Set(
  RUNTIME_SETTINGS.filter((spec) => spec.secret).map((spec) => spec.key),
);

/** Set by the test email (spec §11.6); read-only for the API, written by `writeSystemSetting`. */
export const SMTP_VERIFIED_AT = 'email.smtp.verified_at';

/**
 * Keys whose change needs a fresh MFA check (spec §9.5): SMTP, storage, AI and translation
 * credentials, and the translation endpoint (where the tenant's content is sent).
 */
export function needsStepUp(key: string): boolean {
  return (
    key.startsWith('email.smtp.') ||
    key.startsWith('files.') ||
    // Platform configuration moved out of mjolnir.config (spec §5.3): mail relay, storage and
    // every provider credential.
    key.startsWith('platform.smtp.') ||
    key.startsWith('platform.storage.') ||
    PLATFORM_SECRET_KEYS.has(key) ||
    key === 'ai.provider_credentials' ||
    key === 'ai.speech_credentials' ||
    key === 'translation.provider_credentials' ||
    key === 'translation.provider_base_url'
  );
}

/**
 * `email.smtp.host` is the SSRF-relevant setting (spec §14.5): a tenant admin picks the target of
 * a raw TCP connection nodemailer opens on the shared server process, outside `safeFetch`'s
 * HTTP-only reach. Platform-level `SMTP_HOST` is operator-trusted config (its default is
 * `127.0.0.1`, matching local dev) and is deliberately not restricted here — only this
 * tenant-writable value is checked against the same private/loopback/link-local ranges.
 */
async function checkSmtpHostNotPrivate(value: unknown): Promise<FieldError[]> {
  if (typeof value !== 'string' || value === '') return [];
  const blocked = (): FieldError[] => [
    {
      path: '/body/value',
      code: 'blocked_host',
      message: `"${value}" resolves to a private, loopback or link-local address`,
    },
  ];
  if (isIP(value) !== 0) return isPublicAddress(value) ? [] : blocked();
  try {
    const addresses = await dnsLookup(value, { all: true });
    return addresses.some((a) => !isPublicAddress(a.address)) ? blocked() : [];
  } catch {
    // An unresolvable host poses no SSRF risk; the test-email flow will surface it as unreachable.
    return [];
  }
}

function visible(ctx: RequestContext, definition: SettingDefinition): boolean {
  return definition.scope === 'tenant' || ctx.tenant.isSystem;
}

function toView(
  ctx: RequestContext,
  definition: SettingDefinition,
  stored: StoredSetting | undefined,
): SettingView {
  const value = stored ? stored.value : definition.default;
  return {
    key: definition.key,
    scope: definition.scope,
    group: definition.group,
    permission: definition.permission,
    secret: definition.secret,
    readonly: definition.readonly === true,
    restartRequired: definition.restartRequired,
    // The seed stores every default as a row (spec §6.5), so "default" compares values.
    isDefault: stored === undefined || Value.Equal(stored.value, definition.default),
    canWrite: definition.readonly !== true && ctx.can(definition.permission),
    value: maskValue(definition, value),
    defaultValue: maskValue(definition, definition.default),
    schema: definition.schema,
    updatedAt: isoOrNull(stored?.updatedAt ?? null),
    updatedBy: stored?.updatedBy ?? null,
  };
}

export async function list(request: FastifyRequest): Promise<SettingView[]> {
  const ctx = request.ctx;
  const stored = await readAllSettings(ctx.db.read, request.server.data?.keys ?? null);
  return allSettings()
    .filter((definition) => visible(ctx, definition))
    .map((definition) => toView(ctx, definition, stored.get(definition.key)));
}

function definitionOr404(ctx: RequestContext, key: string): SettingDefinition {
  const definition = getSetting(key);
  if (!definition || !visible(ctx, definition)) {
    throw new AppError({ status: 404, code: 'not_found', detail: `setting ${key}` });
  }
  return definition;
}

export async function update(
  request: FastifyRequest,
  key: string,
  body: UpdateSettingBody,
): Promise<SettingView> {
  const ctx = request.ctx;
  const definition = definitionOr404(ctx, key);
  ctx.require(definition.permission);
  if (definition.readonly) {
    throw new AppError({ status: 400, code: 'bad_request', detail: `setting ${key} is read-only` });
  }
  if (needsStepUp(key)) ctx.requireStepUp();
  const errors = validateSettingValue(definition, body.value);
  if (errors.length > 0) throw new AppError({ status: 422, code: 'validation_failed', errors });
  if (key === 'email.smtp.host') {
    const ssrfErrors = await checkSmtpHostNotPrivate(body.value);
    if (ssrfErrors.length > 0) {
      throw new AppError({ status: 422, code: 'validation_failed', errors: ssrfErrors });
    }
  }
  const keys = request.server.data?.keys ?? null;
  const actorId = ctx.principal.kind === 'user' ? ctx.principal.id : null;
  const at = new Date();

  const stored = await ctx.db.transaction(async (tx) => {
    const before = await readSetting(tx, key, keys);
    await upsertSetting(
      tx,
      definition,
      encodeStoredValue(definition, body.value, keys),
      actorId,
      at,
    );
    // A changed SMTP setting is unverified until the next test email succeeds (spec §11.6).
    if (key.startsWith('email.smtp.') && before !== body.value) {
      await deleteSetting(tx, SMTP_VERIFIED_AT);
    }
    await ctx.audit({
      action: 'settings.update',
      entityType: 'setting',
      entityId: key,
      before: { value: definition.secret ? REDACTED : before },
      after: { value: definition.secret ? REDACTED : body.value },
    });
    return { value: body.value, updatedBy: actorId, updatedAt: at } satisfies StoredSetting;
  });

  await ctx.settings.invalidate(key);
  if (key.startsWith('email.smtp.')) await ctx.settings.invalidate(SMTP_VERIFIED_AT);
  // Every process (API, worker, other API replicas) hears about the change (spec §11.4, §12.7).
  const bus = request.server.stores.bus;
  if (definition.scope === 'platform') {
    // This process serves the new value before answering; the others refresh from the bus.
    const { data } = request.server;
    if (data)
      await refreshPlatformConfig(request.server.apiConfig.config, data.system.primary, data.keys);
    await bus.publish('platform:settings', { key });
  }
  await bus.publish(`tenant:${ctx.tenant.id}:settings`, { tenantId: ctx.tenant.id, key });
  await revokeImpersonationsIfDisabled(request, key, body.value);
  return toView(ctx, definition, stored);
}

/**
 * A tenant that turns impersonation off, or points the support role at a role that does not
 * exist, ends every open impersonation immediately (spec §6.6). The change is applied by the
 * platform admin's own session too, which is the point.
 */
async function revokeImpersonationsIfDisabled(
  request: FastifyRequest,
  key: string,
  value: unknown,
): Promise<void> {
  const ctx = request.ctx;
  const { data, sessions } = request.server;
  if (!data || !sessions) return;
  const disabled =
    (key === 'security.impersonation_enabled' && value === false) ||
    (key === 'security.support_access_role' && value === 'none');
  if (!disabled) return;
  await endImpersonation(
    { data, sessions, log: ctx.log },
    { tenantId: ctx.tenant.id },
    'disabled_by_tenant',
    { requestId: request.id, ip: request.ip, userAgent: request.headers['user-agent'] ?? null },
  );
}

/**
 * Writes a system-managed key such as `email.smtp.verified_at` (spec §11.6): the value comes from
 * the server, not from the client, so the `readonly` flag and the key permission do not apply.
 * Audited and cached like any other write.
 */
export async function writeSystemSetting(
  request: FastifyRequest,
  key: string,
  value: unknown,
): Promise<void> {
  const ctx = request.ctx;
  const definition = definitionOf(key);
  const keys = request.server.data?.keys ?? null;
  const actorId = ctx.principal.kind === 'user' ? ctx.principal.id : null;
  const at = new Date();
  await ctx.db.transaction(async (tx) => {
    const before = await readSetting(tx, key, keys);
    await upsertSetting(tx, definition, encodeStoredValue(definition, value, keys), actorId, at);
    await ctx.audit({
      action: 'settings.update',
      entityType: 'setting',
      entityId: key,
      before: { value: definition.secret ? REDACTED : before },
      after: { value: definition.secret ? REDACTED : value },
    });
  });
  await ctx.settings.invalidate(key);
}
