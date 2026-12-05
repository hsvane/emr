/**
 * Seeded roles (spec §9.7). Idempotent: missing roles are created and missing permission rows
 * added, nothing is removed. The seed calls it, and so does every migration run, because
 * releases migrate but do not seed: a new seeded role or permission must still reach production.
 */
import { eq, inArray } from 'drizzle-orm';
import type { Logger } from 'pino';

import en from '@mjolnir/i18n/messages/en/common.json' with { type: 'json' };
import { SEEDED_ROLES } from '@mjolnir/schemas';

import { newId } from '../ids.js';
import { rolePermissions, roles } from '../schema/tenant/roles.js';
import type { Db } from '../types.js';

/** Seeded role names come from the `en` catalog; tenants rename them later through the panel. */
function seededRoleText(key: string): { name: string; description: string } {
  const catalog = en.roles.seeded as Record<string, { name: string; description: string }>;
  const entry = catalog[key];
  if (!entry) throw new Error(`missing catalog entry for \`roles.seeded.${key}\``);
  return entry;
}

/**
 * Seeds the roles a database is entitled to. `includePlatform` adds `platform_admin`, which only
 * the system database carries. Missing permission rows are added to existing roles too, so a new
 * catalog entry reaches seeded roles after a deploy.
 */
export async function seedRoles(
  db: Db,
  log: Logger,
  { includePlatform }: { includePlatform: boolean },
): Promise<string[]> {
  const wanted = SEEDED_ROLES.filter((role) => includePlatform || !role.systemOnly);
  const existing = await db
    .select({ id: roles.id, key: roles.key })
    .from(roles)
    .where(
      inArray(
        roles.key,
        wanted.map((role) => role.key),
      ),
    );
  const idByKey = new Map(existing.map((row) => [row.key, row.id]));
  const created: string[] = [];

  for (const role of wanted) {
    let roleId = idByKey.get(role.key);
    if (roleId === undefined) {
      roleId = newId();
      const text = seededRoleText(role.key);
      await db.insert(roles).values({
        id: roleId,
        key: role.key,
        name: text.name,
        description: text.description,
        isSystem: true,
      });
      idByKey.set(role.key, roleId);
      created.push(role.key);
    }
    const granted = new Set(
      (
        await db
          .select({ permission: rolePermissions.permission })
          .from(rolePermissions)
          .where(eq(rolePermissions.roleId, roleId))
      ).map((row) => row.permission),
    );
    const missing = role.permissions.filter((permission) => !granted.has(permission));
    if (missing.length > 0) {
      await db
        .insert(rolePermissions)
        .values(missing.map((permission) => ({ roleId: roleId as string, permission })));
    }
  }
  if (created.length > 0) log.info({ roles: created }, 'roles created');
  return created;
}

