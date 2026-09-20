/**
 * `roles`, `role_permissions` and `user_roles` access (spec §9.7, §11.2). Every function takes
 * the `Db` it runs on; the service decides between `ctx.db.read`, `ctx.db.write` and the open
 * transaction.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';

import { newId, type Db } from '@mjolnir/db';
import { invitations, rolePermissions, roles, userRoles } from '@mjolnir/db/schema/tenant';
import type { Role } from '@mjolnir/schemas';

import { iso } from '../../lib/schemas.js';

export type RoleRow = typeof roles.$inferSelect;

export function toRole(row: RoleRow, permissions: string[]): Role {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    description: row.description,
    isSystem: row.isSystem,
    permissions: [...permissions].sort(),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export async function listRoles(db: Db): Promise<RoleRow[]> {
  return db.select().from(roles).orderBy(asc(roles.key));
}

export async function findRoleById(db: Db, id: string): Promise<RoleRow | null> {
  const [row] = await db.select().from(roles).where(eq(roles.id, id)).limit(1);
  return row ?? null;
}

export async function findRoleByKey(db: Db, key: string): Promise<RoleRow | null> {
  const [row] = await db.select().from(roles).where(eq(roles.key, key)).limit(1);
  return row ?? null;
}

export async function findRolesByKeys(db: Db, keys: string[]): Promise<RoleRow[]> {
  if (keys.length === 0) return [];
  return db.select().from(roles).where(inArray(roles.key, keys));
}

/** Permissions of several roles at once: `roleId -> permission[]`. */
export async function permissionsByRole(db: Db, roleIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  for (const id of roleIds) map.set(id, []);
  if (roleIds.length === 0) return map;
  const rows = await db
    .select()
    .from(rolePermissions)
    .where(inArray(rolePermissions.roleId, roleIds));
  for (const row of rows) map.get(row.roleId)?.push(row.permission);
  return map;
}

export async function listRolePermissions(db: Db, roleId: string): Promise<string[]> {
  const rows = await db
    .select({ permission: rolePermissions.permission })
    .from(rolePermissions)
    .where(eq(rolePermissions.roleId, roleId));
  return rows.map((row) => row.permission).sort();
}

export async function insertRole(
  db: Db,
  row: Pick<RoleRow, 'key' | 'name' | 'description'>,
): Promise<RoleRow> {
  const now = new Date();
  const full: RoleRow = { id: newId(), ...row, isSystem: false, createdAt: now, updatedAt: now };
  await db.insert(roles).values(full);
  return full;
}

export async function updateRole(
  db: Db,
  id: string,
  patch: Partial<Pick<RoleRow, 'name' | 'description'>>,
): Promise<void> {
  await db
    .update(roles)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(roles.id, id));
}

export async function replaceRolePermissions(
  db: Db,
  roleId: string,
  permissions: string[],
): Promise<void> {
  await db.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
  const unique = [...new Set(permissions)];
  if (unique.length === 0) return;
  await db.insert(rolePermissions).values(unique.map((permission) => ({ roleId, permission })));
}

/**
 * Removes a role nobody holds any more. The role's invitation rows (pending ones are thereby
 * revoked) go with it; the audit entry keeps the history.
 */
export async function deleteRole(db: Db, id: string): Promise<void> {
  await db.delete(invitations).where(eq(invitations.roleId, id));
  await db.delete(rolePermissions).where(eq(rolePermissions.roleId, id));
  await db.delete(roles).where(eq(roles.id, id));
}

// --- assignments ----------------------------------------------------------------------------

export async function countUsersWithRole(db: Db, roleId: string): Promise<number> {
  const rows = await db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .where(eq(userRoles.roleId, roleId));
  return rows.length;
}

/** Role keys of several users at once: `userId -> key[]`. */
export async function roleKeysByUser(db: Db, userIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  for (const id of userIds) map.set(id, []);
  if (userIds.length === 0) return map;
  const rows = await db
    .select({ userId: userRoles.userId, key: roles.key })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(inArray(userRoles.userId, userIds))
    .orderBy(asc(roles.key));
  for (const row of rows) map.get(row.userId)?.push(row.key);
  return map;
}

export async function listUserRoleKeys(db: Db, userId: string): Promise<string[]> {
  return (await roleKeysByUser(db, [userId])).get(userId) ?? [];
}

export async function replaceUserRoles(db: Db, userId: string, roleIds: string[]): Promise<void> {
  await db.delete(userRoles).where(eq(userRoles.userId, userId));
  const unique = [...new Set(roleIds)];
  if (unique.length === 0) return;
  await db.insert(userRoles).values(unique.map((roleId) => ({ userId, roleId })));
}

export async function assignRole(db: Db, userId: string, roleId: string): Promise<void> {
  const [existing] = await db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .where(and(eq(userRoles.userId, userId), eq(userRoles.roleId, roleId)))
    .limit(1);
  if (existing) return;
  await db.insert(userRoles).values({ userId, roleId });
}
