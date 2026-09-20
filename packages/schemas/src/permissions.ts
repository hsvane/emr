/**
 * Permission catalog and seeded roles (spec §9.7). The catalog is code: the seed writes it to
 * `role_permissions`, the API declares one permission per route and the panel reads it for the
 * roles UI. Adding a permission here is the only step needed to make it grantable.
 */

export const PERMISSIONS = [
  'users.read',
  'users.write',
  'roles.manage',
  'apikeys.manage',
  'audit.read',
  'settings.read',
  'settings.write',
  'files.read',
  'files.write',
  'email.manage',
  'jobs.read',
  'jobs.manage',
  'translations.review',
  'ai.use',
  'ai.manage',
  'channels.manage',
  'inbox.read',
  'inbox.write',
  'posts.read',
  'posts.write',
  'posts.publish',
  'platform.tenants.read',
  'platform.tenants.write',
  'platform.tenants.provision',
  'platform.tenants.delete',
  'platform.tenants.impersonate',
  'platform.settings.write',
  'platform.jobs.manage',
  'platform.migrations.run',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const PERMISSION_SET: ReadonlySet<string> = new Set(PERMISSIONS);

export function isPermission(value: string): value is Permission {
  return PERMISSION_SET.has(value);
}

/** `platform.*` permissions are only meaningful on roles of the system tenant. */
export function isPlatformPermission(permission: Permission): boolean {
  return permission.startsWith('platform.');
}

export const TENANT_PERMISSIONS: readonly Permission[] = PERMISSIONS.filter(
  (permission) => !isPlatformPermission(permission),
);

export const PLATFORM_PERMISSIONS: readonly Permission[] = PERMISSIONS.filter(isPlatformPermission);

/** Keys of the roles every tenant is seeded with, plus the system tenant's `platform_admin`. */
export const SEEDED_ROLE_KEYS = ['owner', 'admin', 'member', 'viewer', 'platform_admin'] as const;

export type SeededRoleKey = (typeof SEEDED_ROLE_KEYS)[number];

export interface SeededRole {
  key: SeededRoleKey;
  /** Only the system tenant seeds this role. */
  systemOnly: boolean;
  permissions: readonly Permission[];
}

const ADMIN_PERMISSIONS: readonly Permission[] = [
  'users.read',
  'users.write',
  'roles.manage',
  'apikeys.manage',
  'audit.read',
  'settings.read',
  'settings.write',
  'files.read',
  'files.write',
  'email.manage',
  'jobs.read',
  'jobs.manage',
  'translations.review',
  'ai.use',
  'ai.manage',
  'channels.manage',
  'inbox.read',
  'inbox.write',
  'posts.read',
  'posts.write',
  'posts.publish',
];

const MEMBER_PERMISSIONS: readonly Permission[] = [
  'users.read',
  'settings.read',
  'files.read',
  'files.write',
  'jobs.read',
  'translations.review',
  'inbox.read',
  'inbox.write',
  'posts.read',
  'posts.write',
];

const VIEWER_PERMISSIONS: readonly Permission[] = [
  'users.read',
  'settings.read',
  'files.read',
  'jobs.read',
  'inbox.read',
  'posts.read',
];

/**
 * Seeded roles. `owner` holds every non-platform permission; `jobs.manage`, `ai.use` and
 * `ai.manage` go to `owner` and `admin` only. Names and descriptions come from the i18n keys
 * `roles.seeded.<key>.name|description`.
 */
export const SEEDED_ROLES: readonly SeededRole[] = [
  { key: 'owner', systemOnly: false, permissions: TENANT_PERMISSIONS },
  { key: 'admin', systemOnly: false, permissions: ADMIN_PERMISSIONS },
  { key: 'member', systemOnly: false, permissions: MEMBER_PERMISSIONS },
  { key: 'viewer', systemOnly: false, permissions: VIEWER_PERMISSIONS },
  { key: 'platform_admin', systemOnly: true, permissions: PLATFORM_PERMISSIONS },
];
