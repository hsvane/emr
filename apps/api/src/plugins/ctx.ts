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
  matchLocale,
  pickSupported,
  type AuditInput,
  type Principal,
  type RequestContext,
} from '../lib/context.js';
import { bindJobs, jobActorOf } from '../lib/jobs-registry.js';
import { AppError, tenantUnavailable } from '../lib/problem.js';
import { createSettingsReader } from '../lib/settings.js';
import { createTenantStorage } from '../lib/storage.js';
import { createAiRunner } from '../modules/ai/runner.js';
import { insertAuditEntry } from '../modules/audit/repository.js';
import { prefixedCacheStore, tenantCachePrefix } from '../stores/cache-store.js';

/** Route scopes that run with a tenant context (spec §10.1). */
export const SCOPED_PREFIXES = ['/v1/', '/auth/', '/platform/', '/files/'];
const PLATFORM_PREFIX = '/platform/';

const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$/;

export type HintSource = 'api_key' | 'header' | 'path' | 'subdomain';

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
  /** `SECURITY_API_KEY_PREFIX`; API keys carry their tenant slug (`<prefix>_<slug>_<secret>`). */
  apiKeyPrefix: string;
}

/** Splits a bearer API key into its parts, or returns null when it does not look like one. */
export function parseApiKey(
  value: string,
  prefix: string,
): { slug: string; secret: string } | null {
  const match = /^([a-z0-9]+)_([a-z0-9-]+)_([A-Za-z0-9]{32})$/.exec(value);
  if (!match || match[1] !== prefix) return null;
  return { slug: match[2] as string, secret: match[3] as string };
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

/** Extracts the tenant hint (spec §6.3 inputs 1, 2, 4 and 5; signed links carry the tenant id in their body). */
export function tenantHint(inputs: HintInputs): TenantHint | null {
  const authorization = header(inputs.headers, 'authorization');
  if (authorization?.toLowerCase().startsWith('bearer ')) {
    const parsed = parseApiKey(authorization.slice(7).trim(), inputs.apiKeyPrefix);
    if (parsed) return { slug: parsed.slug, source: 'api_key' };
  }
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
      // Platform calls without a hint belong to the system tenant (spec §6.3); every other
      // scoped route needs one.
      if (!isPlatform) {
        throw new AppError({
          status: 404,
          code: 'tenant_not_found',
          detail: 'tenant hint missing',
        });
      }
      tenant = system;
    } else {
      if (!SLUG.test(hint.slug)) throw new AppError({ status: 404, code: 'tenant_not_found' });
      tenant = await manager.resolve({ slug: hint.slug });
      if (!tenant) throw new AppError({ status: 404, code: 'tenant_not_found' });
    }
  }
  if (isPlatform && !tenant.isSystem) {
    throw new AppError({ status: 403, code: 'tenant_mismatch' });
  }
  try {
    manager.gate(tenant);
  } catch (err) {
    if (err instanceof TenantUnavailableError) throw tenantUnavailable(err);
    throw err;
  }
  return tenant;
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
      apiKeyPrefix: config.SECURITY_API_KEY_PREFIX,
    });
    const tenant = await resolveTenant(manager, hint, route.startsWith(PLATFORM_PREFIX));
    const db = (await manager.routerFor(tenant)).forRequest();
    // The auth plugin replaces the principal and permissions once it has resolved the session or
    // API key; every helper below reads them through `ctx` so that it sees the replacement.
    const principal: Principal = { kind: 'anonymous' };
    // `request.log` is the pino child of the request-id plugin; Fastify only types it as the base logger.
    const log = (request.log as Logger).child({ tenantId: tenant.id, tenantSlug: tenant.slug });
    const settings = createSettingsReader({
      db: db.read,
      keys: data.keys,
      cache: app.cache,
      tenantId: tenant.id,
    });
    // Locale chain (spec §15.1): the client's `Accept-Language` (the panel sends its active
    // locale), else the tenant setting, else the app default. The auth plugin puts the user's
    // saved locale on top once the session is known.
    const locale =
      matchLocale(header(request.headers, 'accept-language'), supportedLocales) ??
      pickSupported(
        (await settings.get<string | null>('general.default_locale')) ?? config.APP_DEFAULT_LOCALE,
        supportedLocales,
      );

    const ctx: RequestContext = {
      requestId: request.id,
      tenant,
      db,
      principal,
      permissions: new Set(),
      locale,
      can: (permission) => ctx.permissions.has(permission),
      require(permission) {
        if (ctx.principal.kind === 'anonymous') {
          throw new AppError({ status: 401, code: 'unauthorized' });
        }
        if (!ctx.permissions.has(permission)) {
          throw new AppError({ status: 403, code: 'forbidden', detail: permission });
        }
      },
      requireStepUp() {
        // Anonymous requests cannot step up; the auth plugin installs the real check.
        throw new AppError({ status: 401, code: 'unauthorized' });
      },
      async audit(entry: AuditInput) {
        await insertAuditEntry(db.write, {
          ...auditActor(ctx.principal),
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
      jobs: bindJobs({
        queue: app.stores.queue,
        registry: app.registry,
        tenantId: tenant.id,
        requestId: request.id,
        actor: () => jobActorOf(ctx.principal),
      }),
      cache: prefixedCacheStore(app.cache, tenantCachePrefix(tenant.id)),
      settings,
      storage: createTenantStorage(app.storage, tenant.id),
      // Deferred `context`: the runner reads the principal and permissions the auth plugin
      // installs later, so it may only reach for `ctx` inside a method body.
      ai: createAiRunner({
        config,
        registry: app.registry,
        stores: app.stores,
        context: () => ctx,
      }),
      log,
    };
    request.ctx = ctx;
    request.log = log;
  });
};

export default fp(ctxPlugin, { name: 'ctx', dependencies: ['request-id'] });
