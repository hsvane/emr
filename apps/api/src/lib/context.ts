/**
 * The request context (spec §6.4): the only path to tenant data. The ctx plugin builds one per
 * request on the tenant-scoped route scopes; the job runtime builds one per job
 * (`jobs/runtime.ts`), with an anonymous principal and the job actor on audit entries.
 */
import type { Logger } from 'pino';

import type { RequestDb, TenantRecord } from '@mjolnir/db';
import type { AuditActorType } from '@mjolnir/schemas';

import type { AiRunner } from './ai.js';
import type { JobsHandle } from './jobs-registry.js';
import type { SettingsReader } from './settings.js';
import type { TenantStorage } from './storage.js';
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
  /** Job queue with `tenantId`, `requestId` and the actor pre-bound (spec §12.5). */
  jobs: JobsHandle;
  /** Cache store confined to `mj:<tenantId>:` (spec §12.2). */
  cache: CacheStore;
  /** Cached, decrypted settings of the tenant (spec §11.4). */
  settings: SettingsReader;
  /** Storage with every key under `t/<tenantId>/` (spec §11.5). */
  storage: TenantStorage;
  /** AI capabilities of the tenant (spec §11.7): gating, provider calls and their recording. */
  ai: AiRunner;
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
        // Spec §6.6: the platform user is both the actor and the impersonator.
        actorType: 'impersonation',
        actorId: principal.platformUserId,
        impersonatorId: principal.platformUserId,
      };
    case 'anonymous':
      return { actorType: 'system', actorId: null, impersonatorId: null };
  }
}

/**
 * The first `Accept-Language` entry that the deployment supports, or `undefined` when none
 * matches (spec §15.1). Exact tags win over language-only matches (`es-MX` → `es`).
 */
export function matchLocale(
  acceptLanguage: string | undefined,
  supported: readonly string[],
): string | undefined {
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
  return undefined;
}

/** `matchLocale`, else `fallback` when supported, else the first supported locale. */
export function negotiateLocale(
  acceptLanguage: string | undefined,
  supported: readonly string[],
  fallback: string,
): string {
  return matchLocale(acceptLanguage, supported) ?? pickSupported(fallback, supported);
}

/** `candidate` when the deployment supports it (case-insensitive), else the first supported. */
export function pickSupported(candidate: string | undefined, supported: readonly string[]): string {
  const found = candidate
    ? supported.find((locale) => locale.toLowerCase() === candidate.toLowerCase())
    : undefined;
  return found ?? supported[0] ?? candidate ?? 'en';
}
