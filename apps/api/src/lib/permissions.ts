/**
 * Effective permissions of a user (spec §9.7): the union of the permissions of the roles
 * assigned to them. The auth plugin caches the result per tenant and user for 30 seconds; role
 * and assignment writes call `invalidatePermissions`.
 */
import { eq } from 'drizzle-orm';

import type { Db } from '@mjolnir/db';
import { rolePermissions, roles, userRoles } from '@mjolnir/db/schema/tenant';

import type { CacheStore } from '../stores/cache-store.js';

export const PERMISSIONS_CACHE_TTL_SECONDS = 30;

export interface UserGrants {
  roles: string[];
  permissions: string[];
}

/** Roles whose members count as administrators for `security.mfa_policy = required_admins`. */
export const ADMIN_PERMISSIONS: readonly string[] = ['roles.manage', 'users.write'];

export async function loadUserGrants(db: Db, userId: string): Promise<UserGrants> {
  const rows = await db
    .select({ roleKey: roles.key, permission: rolePermissions.permission })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .leftJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
    .where(eq(userRoles.userId, userId));
  const roleKeys = new Set<string>();
  const permissions = new Set<string>();
  for (const row of rows) {
    roleKeys.add(row.roleKey);
    if (row.permission) permissions.add(row.permission);
  }
  return { roles: [...roleKeys].sort(), permissions: [...permissions].sort() };
}

// Callers pass the tenant-prefixed `ctx.cache`; the tenant id in the key is belt and braces.
const cacheKey = (tenantId: string, userId: string) => `perm:${tenantId}:${userId}`;

export async function cachedUserGrants(
  cache: CacheStore,
  db: Db,
  tenantId: string,
  userId: string,
): Promise<UserGrants> {
  return cache.getOrSet(cacheKey(tenantId, userId), PERMISSIONS_CACHE_TTL_SECONDS, () =>
    loadUserGrants(db, userId),
  );
}

/** Drops the cached grants of one user, or of every user of the tenant when `userId` is omitted. */
export async function invalidatePermissions(
  cache: CacheStore,
  tenantId: string,
  userId?: string,
): Promise<void> {
  if (userId) await cache.delete(cacheKey(tenantId, userId));
  else await cache.deletePrefix(`perm:${tenantId}:`);
}

export function isAdminGrant(permissions: Iterable<string>): boolean {
  for (const permission of permissions) {
    if (ADMIN_PERMISSIONS.includes(permission)) return true;
  }
  return false;
}
