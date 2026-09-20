import { users } from './users.js';
import { t } from '../../dsl/index.js';

export const roles = t.table(
  'roles',
  {
    id: t.id(),
    key: t.text('key', { length: 64 }).notNull(),
    name: t.text('name', { length: 120 }).notNull(),
    description: t.text('description'),
    /** Seeded roles cannot be deleted (spec §9.7). */
    isSystem: t.boolean('is_system').notNull().default(false),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [t.unique('roles_key_uq').on(cols.key)],
);

/** One row per granted permission; the string comes from the catalog in `@mjolnir/schemas`. */
export const rolePermissions = t.table(
  'role_permissions',
  {
    roleId: t
      .uuidRef('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permission: t.text('permission', { length: 64 }).notNull(),
  },
  (cols) => [t.primaryKey({ columns: [cols.roleId, cols.permission] })],
);

export const userRoles = t.table(
  'user_roles',
  {
    userId: t
      .uuidRef('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleId: t
      .uuidRef('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
  },
  (cols) => [
    t.primaryKey({ columns: [cols.userId, cols.roleId] }),
    t.index('user_roles_role_idx').on(cols.roleId),
  ],
);
