/**
 * Panel URLs per tenant (spec §4.4): links in emails must land on the tenant's own panel origin
 * or path prefix, in every tenancy mode and resolution topology.
 */
import type { MjolnirConfig } from '@mjolnir/config';
import type { TenantRecord } from '@mjolnir/db';

const trimSlash = (value: string) => value.replace(/\/+$/, '');

/** Base URL of the panel of `tenant`, without a trailing slash. */
export function panelUrl(
  config: MjolnirConfig,
  tenant: Pick<TenantRecord, 'slug' | 'isSystem'>,
): string {
  const appUrl = trimSlash(config.APP_URL);
  if (config.TENANCY_MODE === 'single') return appUrl;
  if (config.TENANCY_RESOLUTION === 'subdomain') {
    const url = new URL(config.APP_URL);
    const label = tenant.isSystem ? config.TENANCY_ADMIN_SUBDOMAIN : tenant.slug;
    url.hostname = `${label}.${config.APP_BASE_DOMAIN}`;
    url.pathname = '/';
    return trimSlash(url.toString());
  }
  if (tenant.isSystem) return `${appUrl}/admin`;
  return `${appUrl}${trimSlash(config.TENANCY_PATH_PREFIX)}/${tenant.slug}`;
}

/** `panelUrl` plus a panel route and query parameters. */
export function panelLink(
  config: MjolnirConfig,
  tenant: Pick<TenantRecord, 'slug' | 'isSystem'>,
  path: string,
  params: Record<string, string>,
): string {
  const query = new URLSearchParams(params).toString();
  return `${panelUrl(config, tenant)}${path}${query ? `?${query}` : ''}`;
}
