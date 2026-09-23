/**
 * Role rules (spec §9.7, §11.2): permissions must exist in the catalog, `platform.*` is accepted
 * only in the system tenant, `is_system` roles are read-only except for the permission edits of
 * `admin`, `member` and `viewer`, and every change invalidates the permission cache and is
 * audited with `before`/`after`.
 */
import type { FastifyRequest } from 'fastify';

import {
  isPermission,
  isPlatformPermission,
  type CreateRoleBody,
  type Role,
  type UpdateRoleBody,
} from '@mjolnir/schemas';

import {
  countUsersWithRole,
  deleteRole,
  findRoleById,
  findRoleByKey,
  insertRole,
  listRolePermissions,
  listRoles,
  permissionsByRole,
  replaceRolePermissions,
  toRole,
  updateRole,
  type RoleRow,
} from './repository.js';
import type { RequestContext } from '../../lib/context.js';
import { invalidatePermissions } from '../../lib/permissions.js';
import { AppError } from '../../lib/problem.js';

/** System roles whose permissions may still be edited (spec §11.2). */
const EDITABLE_SYSTEM_ROLES: readonly string[] = ['admin', 'member', 'viewer'];

/** Throws `invalid_permission` for unknown entries or `platform.*` outside the system tenant. */
export function validatePermissions(ctx: RequestContext, permissions: string[]): string[] {
  const errors: { path: string; code: string; message: string }[] = [];
  permissions.forEach((permission, index) => {
    if (!isPermission(permission)) {
      errors.push({ path: `/body/permissions/${index}`, code: 'unknown', message: permission });
    } else if (!ctx.tenant.isSystem && isPlatformPermission(permission)) {
      errors.push({
        path: `/body/permissions/${index}`,
        code: 'platform_only',
        message: permission,
      });
    }
  });
  if (errors.length > 0) {
    throw new AppError({ status: 422, code: 'invalid_permission', errors });
  }
  return [...new Set(permissions)].sort();
}

async function roleOr404(ctx: RequestContext, id: string): Promise<RoleRow> {
  const role = await findRoleById(ctx.db.read, id);
  if (!role) throw new AppError({ status: 404, code: 'not_found' });
  return role;
}

export async function list(request: FastifyRequest): Promise<Role[]> {
  const db = request.ctx.db.read;
  const rows = await listRoles(db);
  const permissions = await permissionsByRole(
    db,
    rows.map((row) => row.id),
  );
  return rows.map((row) => toRole(row, permissions.get(row.id) ?? []));
}

export async function get(request: FastifyRequest, id: string): Promise<Role> {
  const ctx = request.ctx;
  const role = await roleOr404(ctx, id);
  return toRole(role, await listRolePermissions(ctx.db.read, role.id));
}

export async function create(request: FastifyRequest, body: CreateRoleBody): Promise<Role> {
  const ctx = request.ctx;
  const permissions = validatePermissions(ctx, body.permissions);
  if (await findRoleByKey(ctx.db.write, body.key)) {
    throw new AppError({
      status: 409,
      code: 'conflict',
      detail: `role ${body.key} already exists`,
    });
  }
  return ctx.db.transaction(async (tx) => {
    const row = await insertRole(tx, {
      key: body.key,
      name: body.name,
      description: body.description ?? null,
    });
    await replaceRolePermissions(tx, row.id, permissions);
    const role = toRole(row, permissions);
    await ctx.audit({ action: 'roles.create', entityType: 'role', entityId: row.id, after: role });
    return role;
  });
}

export async function update(
  request: FastifyRequest,
  id: string,
  body: UpdateRoleBody,
): Promise<Role> {
  const ctx = request.ctx;
  const row = await roleOr404(ctx, id);
  const before = toRole(row, await listRolePermissions(ctx.db.read, row.id));
  const editsMetadata = body.name !== undefined || body.description !== undefined;
  if (row.isSystem && (editsMetadata || !EDITABLE_SYSTEM_ROLES.includes(row.key))) {
    throw new AppError({ status: 409, code: 'role_protected' });
  }
  const permissions =
    body.permissions === undefined
      ? before.permissions
      : validatePermissions(ctx, body.permissions);
  const after = await ctx.db.transaction(async (tx) => {
    if (editsMetadata) {
      await updateRole(tx, row.id, {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
      });
    }
    if (body.permissions !== undefined) await replaceRolePermissions(tx, row.id, permissions);
    const updated = (await findRoleById(tx, row.id)) ?? row;
    const role = toRole(updated, permissions);
    await ctx.audit({
      action: 'roles.update',
      entityType: 'role',
      entityId: row.id,
      before,
      after: role,
    });
    return role;
  });
  await invalidatePermissions(ctx.cache, ctx.tenant.id);
  return after;
}

export async function remove(request: FastifyRequest, id: string): Promise<void> {
  const ctx = request.ctx;
  const row = await roleOr404(ctx, id);
  if (row.isSystem) throw new AppError({ status: 409, code: 'role_protected' });
  const before = toRole(row, await listRolePermissions(ctx.db.read, row.id));
  await ctx.db.transaction(async (tx) => {
    // Checked inside the transaction so a concurrent assignment cannot slip through.
    if ((await countUsersWithRole(tx, row.id)) > 0) {
      throw new AppError({ status: 409, code: 'role_in_use' });
    }
    await deleteRole(tx, row.id);
    await ctx.audit({ action: 'roles.delete', entityType: 'role', entityId: row.id, before });
  });
  await invalidatePermissions(ctx.cache, ctx.tenant.id);
}
