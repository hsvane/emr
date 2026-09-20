/**
 * The request context (spec §6.4): the only path to tenant data. The ctx plugin builds one per
 * request on the tenant-scoped route scopes; the worker builds one per job (Stage 5). Fields
 * that belong to later stages (`principal` beyond `anonymous`, `jobs`, `cache`, `storage`) are
 * declared now so that module code written against `ctx` does not change shape later.
 */
import type { Logger } from 'pino';

import type { RequestDb, TenantRecord } from '@mjolnir/db';
import type { AuditActorType } from '@mjolnir/schemas';

import type { CacheStore } from '../stores/cache-store.js';

export type Principal =
  | { kind: 'user'; id: string; sessionId: string; roles: string[]; mfaVerifiedAt: Date | null }
  | { kind: 'api_key'; id: string; scopes: string[] }
  | {
      kind: 'impersonation';
      platformUserId: string;
      sessionId: string;
      roleKey: string;
      expiresAt: Date;
      reason: string;
    }
  | { kind: 'anonymous' };

/** What a mutation records (spec §11.3); actor, ip, user agent and request id come from `ctx`. */
export interface AuditInput {
  /** `users.create`, `roles.update`, … (spec §11.3 naming). */
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
}

export interface AuditActor {
  actorType: AuditActorType;
  actorId: string | null;
  impersonatorId: string | null;
}

export interface RequestContext {
  requestId: string;
  tenant: TenantRecord;
  /** Per-request view of the tenant's `DbRouter` (spec §7.3): `read`, `write`, `transaction`. */
  db: RequestDb;
  principal: Principal;
  permissions: ReadonlySet<string>;
  /** Negotiated locale (spec §15.1), always one of `APP_SUPPORTED_LOCALES`. */
  locale: string;
  can(permission: string): boolean;
  /** Throws a 403 problem when the principal lacks `permission`. */
  require(permission: string): void;
  /** Throws a 403 `step_up_required` problem when the last MFA check is older than allowed (spec §9.5). */
  requireStepUp(maxAgeMinutes?: number): void;
  /** Appends to `audit_log` on `ctx.db.write`, i.e. inside the caller's open transaction (spec §11.3). */
  audit(entry: AuditInput): Promise<void>;
  /** Pre-bound job queue (Stage 5). */
  jobs: unknown;
  /** Cache store; Stage 5 wraps it so keys are prefixed with the tenant id (spec §12.3). */
  cache: CacheStore;
  /** Tenant-prefixed storage (Stage 4). */
  storage: unknown;
  /** Child logger carrying `requestId`, `tenantId` and `tenantSlug`. */
  log: Logger;
}

/** Maps the principal to the actor columns of `audit_log`. */
export function auditActor(principal: Principal): AuditActor {
  switch (principal.kind) {
    case 'user':
      return { actorType: 'user', actorId: principal.id, impersonatorId: null };
    case 'api_key':
      return { actorType: 'api_key', actorId: principal.id, impersonatorId: null };
    case 'impersonation':
      return {
        actorType: 'impersonation',
        actorId: null,
        impersonatorId: principal.platformUserId,
      };
    case 'anonymous':
      return { actorType: 'system', actorId: null, impersonatorId: null };
  }
}

/**
 * Picks the locale of the request (spec §15.1): the first `Accept-Language` entry that the
 * deployment supports, else the tenant default, else the first supported locale.
 */
export function negotiateLocale(
  acceptLanguage: string | undefined,
  supported: readonly string[],
  fallback: string,
): string {
  const lower = supported.map((locale) => locale.toLowerCase());
  const ranked = (acceptLanguage ?? '')
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params
        .map((param) => param.trim())
        .find((param) => param.startsWith('q='))
        ?.slice(2);
      const weight = q === undefined ? 1 : Number(q);
      return { tag: tag.trim().toLowerCase(), weight: Number.isFinite(weight) ? weight : 0, index };
    })
    .filter((entry) => entry.tag.length > 0 && entry.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index);
  for (const { tag } of ranked) {
    const exact = lower.indexOf(tag);
    if (exact >= 0) return supported[exact] as string;
    const base = tag.split('-')[0] as string;
    const partial = lower.findIndex((locale) => locale === base || locale.startsWith(`${base}-`));
    if (partial >= 0) return supported[partial] as string;
  }
  if (lower.includes(fallback.toLowerCase())) return fallback;
  return supported[0] ?? fallback;
}
