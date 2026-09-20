/**
 * Tenant slug and router basename from the current location (spec §16.1, §6.3).
 *
 * The slug is only a *hint*: the API validates it against the session and never authorizes by
 * it. What matters here is that the panel mounts its router under the right basename and sends
 * the same hint the API would derive from the URL.
 */
import type { TenancyMode, TenancyResolution } from './env.js';

/** Slug of the system tenant in every mode (spec §6.3, §7). */
export const SYSTEM_TENANT_SLUG = 'admin';

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$/;

export interface TenantLocationInput {
  mode: TenancyMode;
  resolution: TenancyResolution;
  /** `TENANCY_PATH_PREFIX`, e.g. `/site`. */
  pathPrefix: string;
  /** `TENANCY_ADMIN_SUBDOMAIN`, the host label that maps to the system tenant. */
  adminSubdomain: string;
  /** `APP_BASE_DOMAIN`, e.g. `example.com`. */
  baseDomain: string;
  hostname: string;
  pathname: string;
}

export interface TenantLocation {
  /** Tenant hint sent as `X-Tenant`; empty when the location names no tenant. */
  slug: string;
  /** React Router basename, always starting with `/` and without a trailing slash (except `/`). */
  basename: string;
  /** Where the slug came from; `none` means the location matched nothing. */
  source: 'single' | 'subdomain' | 'path' | 'none';
}

export function isTenantSlug(value: string): boolean {
  return SLUG_PATTERN.test(value);
}

function fromSubdomain(input: TenantLocationInput): TenantLocation | undefined {
  const host = input.hostname.toLowerCase();
  const base = input.baseDomain.toLowerCase();
  if (!host.endsWith(`.${base}`)) return undefined;
  const label = host.slice(0, -(base.length + 1));
  if (label.includes('.') || !isTenantSlug(label)) return undefined;
  const slug = label === input.adminSubdomain.toLowerCase() ? SYSTEM_TENANT_SLUG : label;
  return { slug, basename: '/', source: 'subdomain' };
}

function fromPath(input: TenantLocationInput): TenantLocation | undefined {
  const segments = input.pathname.split('/').filter((segment) => segment !== '');
  const prefixSegments = input.pathPrefix.split('/').filter((segment) => segment !== '');
  const adminBase = `/${SYSTEM_TENANT_SLUG}`;
  if (segments[0] === SYSTEM_TENANT_SLUG && prefixSegments[0] !== SYSTEM_TENANT_SLUG) {
    return { slug: SYSTEM_TENANT_SLUG, basename: adminBase, source: 'path' };
  }
  const matchesPrefix = prefixSegments.every((segment, index) => segments[index] === segment);
  const slug = segments[prefixSegments.length];
  if (!matchesPrefix || slug === undefined || !isTenantSlug(slug)) return undefined;
  return {
    slug,
    basename: `/${[...prefixSegments, slug].join('/')}`,
    source: 'path',
  };
}

/**
 * Where the bare root of a multi-tenant deployment should go (spec §16.1): in path mode (or
 * `both` when the host names no tenant) the system tenant lives under `/admin`, so `/` is
 * redirected there instead of showing "tenant not found". Returns `undefined` when the location
 * should be left alone.
 */
export function rootRedirect(input: TenantLocationInput): string | undefined {
  if (input.mode !== 'multi' || input.resolution === 'subdomain') return undefined;
  const segments = input.pathname.split('/').filter((segment) => segment !== '');
  if (segments.length !== 0) return undefined;
  return `/${SYSTEM_TENANT_SLUG}`;
}

export function resolveTenantLocation(input: TenantLocationInput): TenantLocation {
  if (input.mode === 'single') {
    return { slug: SYSTEM_TENANT_SLUG, basename: '/', source: 'single' };
  }
  const bySubdomain =
    input.resolution === 'subdomain' || input.resolution === 'both'
      ? fromSubdomain(input)
      : undefined;
  if (bySubdomain) return bySubdomain;
  const byPath =
    input.resolution === 'path' || input.resolution === 'both' ? fromPath(input) : undefined;
  if (byPath) return byPath;
  return { slug: '', basename: '/', source: 'none' };
}
