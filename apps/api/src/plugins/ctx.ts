/**
 * Tenant resolution and request context (spec §6.3, §6.4, §4.5 steps 3–5). On the tenant-scoped
 * route scopes the hook turns the tenant hint into a `TenantRecord`, gates it, picks its
 * `DbRouter` and decorates `request.ctx`. The hint never authorizes anything by itself: once
 * sessions exist (Stage 3) the principal's tenant must equal the hinted one (`tenant_mismatch`).
 */
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import type { Logger } from 'pino';

import { TenantUnavailableError, type TenantDbManager, type TenantRecord } from '@mjolnir/db';

import {
  auditActor,
  negotiateLocale,
  type AuditInput,
  type Principal,
  type RequestContext,
} from '../lib/context.js';
import { AppError } from '../lib/problem.js';
import { insertAuditEntry } from '../modules/audit/repository.js';

/** Route scopes that run with a tenant context (spec §10.1). */
const SCOPED_PREFIXES = ['/v1/', '/auth/', '/platform/', '/files/'];
const PLATFORM_PREFIX = '/platform/';

const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$/;

export type HintSource = 'header' | 'path' | 'subdomain';

export interface TenantHint {
  slug: string;
  source: HintSource;
}

export interface HintInputs {
  headers: Record<string, string | string[] | undefined>;
  resolution: 'subdomain' | 'path' | 'both';
  pathPrefix: string;
  baseDomain: string;
  adminSubdomain: string;
  apiSubdomain: string;
  systemSlug: string;
}

function header(headers: HintInputs['headers'], name: string): string | undefined {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/** Slug from `Referer` when the panel runs at `TENANCY_PATH_PREFIX/<slug>/` (same-origin call). */
function pathHint(referer: string | undefined, pathPrefix: string): string | undefined {
  if (!referer) return undefined;
  let pathname: string;
  try {
    pathname = new URL(referer).pathname;
  } catch {
    return undefined;
  }
  const prefix = pathPrefix.endsWith('/') ? pathPrefix : `${pathPrefix}/`;
  if (!pathname.startsWith(prefix)) return undefined;
  return pathname.slice(prefix.length).split('/')[0] || undefined;
}

/** Subdomain label of `Origin` (or `Host`) under `APP_BASE_DOMAIN`, e.g. `acme` of `acme.example.com`. */
function subdomainHint(inputs: HintInputs): string | undefined {
  const origin = header(inputs.headers, 'origin');
  let host: string | undefined;
  if (origin) {
    try {
      host = new URL(origin).hostname;
    } catch {
      host = undefined;
    }
  }
  host ??= header(inputs.headers, 'host')?.replace(/:\d+$/, '');
  if (!host) return undefined;
  const suffix = `.${inputs.baseDomain.toLowerCase()}`;
  const lower = host.toLowerCase();
  if (!lower.endsWith(suffix)) return undefined;
  const label = lower.slice(0, -suffix.length);
  if (label.includes('.') || label.length === 0) return undefined;
  if (label === inputs.adminSubdomain) return inputs.systemSlug;
  // The API's own host name carries no tenant.
  if (label === inputs.apiSubdomain) return undefined;
  return label;
}

/** Extracts the tenant hint (spec §6.3 inputs 1, 4 and 5; 2 and 3 arrive with API keys and signed links). */
export function tenantHint(inputs: HintInputs): TenantHint | null {
  const fromHeader = header(inputs.headers, 'x-tenant')?.trim().toLowerCase();
  if (fromHeader) return { slug: fromHeader, source: 'header' };
  if (inputs.resolution !== 'subdomain') {
    const slug = pathHint(header(inputs.headers, 'referer'), inputs.pathPrefix);
    if (slug) return { slug: slug.toLowerCase(), source: 'path' };
  }
  if (inputs.resolution !== 'path') {
    const slug = subdomainHint(inputs);
    if (slug) return { slug, source: 'subdomain' };
  }
  return null;
}

function unavailable(err: TenantUnavailableError): AppError {
  switch (err.reason) {
    case 'not_found':
      return new AppError({ status: 404, code: 'tenant_not_found', cause: err });
    case 'suspended':
      return new AppError({ status: 423, code: 'tenant_suspended', cause: err });
    case 'provisioning':
    case 'deleting':
    case 'schema_behind':
    case 'no_database':
      return new AppError({
        status: 503,
        code: 'tenant_unavailable',
        detail: err.reason.replace('_', ' '),
        headers: { 'retry-after': '30' },
        cause: err,
      });
  }
}

async function resolveTenant(
  manager: TenantDbManager,
  hint: TenantHint | null,
  isPlatform: boolean,
): Promise<TenantRecord> {
  const system = await manager.systemTenant();
  let tenant: TenantRecord | null;
  if (manager.mode === 'single') {
    // Single mode has one tenant; a foreign hint is a stale panel, not a different tenant.
    if (hint && hint.slug !== system.slug) {
      throw new AppError({ status: 404, code: 'tenant_not_found' });
    }
    tenant = system;
  } else {
    if (!hint) {
      throw new AppError({ status: 404, code: 'tenant_not_found', detail: 'tenant hint missing' });
    }
    if (!SLUG.test(hint.slug)) throw new AppError({ status: 404, code: 'tenant_not_found' });
    tenant = await manager.resolve({ slug: hint.slug });
    if (!tenant) throw new AppError({ status: 404, code: 'tenant_not_found' });
  }
  if (isPlatform && !tenant.isSystem) {
    throw new AppError({ status: 403, code: 'tenant_mismatch' });
  }
  try {
    manager.gate(tenant);
  } catch (err) {
    if (err instanceof TenantUnavailableError) throw unavailable(err);
    throw err;
  }
  return tenant;
}

function notYet(what: string, stage: number): never {
  throw new Error(`${what} is not available until Stage ${stage}`);
}

const ctxPlugin: FastifyPluginAsync = async (app) => {
  const { config } = app.apiConfig;
  const supportedLocales = config.APP_SUPPORTED_LOCALES.split(',')
    .map((locale) => locale.trim())
    .filter(Boolean);

  // Fastify wants a primitive or getter here; the hook assigns the real object per request.
  app.decorateRequest('ctx', null as unknown as RequestContext);

  app.addHook('onRequest', async (request: FastifyRequest) => {
    const route = request.routeOptions.url;
    if (!route || !SCOPED_PREFIXES.some((prefix) => route.startsWith(prefix))) return;
    if (request.routeOptions.config.tenant === false) return;
    const data = app.data;
    if (!data) {
      throw new AppError({
        status: 503,
        code: 'service_unavailable',
        detail: 'database not configured',
      });
    }
    const manager = data.tenants;
    const hint = tenantHint({
      headers: request.headers,
      resolution: config.TENANCY_RESOLUTION,
      pathPrefix: config.TENANCY_PATH_PREFIX,
      baseDomain: config.APP_BASE_DOMAIN,
      adminSubdomain: config.TENANCY_ADMIN_SUBDOMAIN,
      apiSubdomain: config.TENANCY_API_SUBDOMAIN,
      systemSlug: (await manager.systemTenant()).slug,
    });
    const tenant = await resolveTenant(manager, hint, route.startsWith(PLATFORM_PREFIX));
    const db = (await manager.routerFor(tenant)).forRequest();
    const principal: Principal = { kind: 'anonymous' };
    const permissions: ReadonlySet<string> = new Set();
    // `request.log` is the pino child of the request-id plugin; Fastify only types it as the base logger.
    const log = (request.log as Logger).child({ tenantId: tenant.id, tenantSlug: tenant.slug });

    const ctx: RequestContext = {
      requestId: request.id,
      tenant,
      db,
      principal,
      permissions,
      locale: negotiateLocale(
        header(request.headers, 'accept-language'),
        supportedLocales,
        tenant.defaultLocale,
      ),
      can: (permission) => permissions.has(permission),
      require(permission) {
        if (!permissions.has(permission)) {
          throw new AppError({ status: 403, code: 'forbidden', detail: permission });
        }
      },
      requireStepUp: () => notYet('step-up', 3),
      async audit(entry: AuditInput) {
        await insertAuditEntry(db.write, {
          ...auditActor(principal),
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId ?? null,
          before: entry.before ?? null,
          after: entry.after ?? null,
          ip: request.ip,
          userAgent: header(request.headers, 'user-agent') ?? null,
          requestId: request.id,
        });
      },
      jobs: null,
      cache: null,
      storage: null,
      log,
    };
    request.ctx = ctx;
    request.log = log;
  });
};

export default fp(ctxPlugin, { name: 'ctx', dependencies: ['request-id'] });
