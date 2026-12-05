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
  // Cleft Care EMR (plan/14). Clinical data is further limited by the org scope and, for
  // clinical writes, by the author's specialties.
  'organizations.manage',
  'orgs.all',
  'catalogs.manage',
  'patients.read',
  'patients.write',
  // Delete a patient (soft): admins and owners only, never the registration or screening roles.
  'patients.delete',
  'clinical.write',
  'rounds.read',
  'rounds.manage',
  'screening.run',
  // Screening section: write the chart section of a station for a patient whose screening visit
  // is in progress, without holding that specialty (volunteers, often on one shared user).
  'screening.record',
  // The Supervisor station: general data, Approve/Hold, move to any station, relink a card.
  'screening.supervise',
  'planning.manage',
  'postop.write',
  'reports.read',
  'whatsapp.send',
  'whatsapp.manage',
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
export const SEEDED_ROLE_KEYS = [
  'owner',
  'admin',
  'member',
  'viewer',
  'platform_admin',
  'specialist',
  'data_registration',
  'partner_team',
  'org_admin',
  'super_admin',
  'screening',
] as const;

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
  'patients.delete',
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
];

const VIEWER_PERMISSIONS: readonly Permission[] = [
  'users.read',
  'settings.read',
  'files.read',
  'jobs.read',
  'inbox.read',
];

// --- Cleft Care EMR roles (plan/14, product SPEC §3) ---------------------------------------

const EMR_BASE: readonly Permission[] = [
  'users.read',
  'settings.read',
  'files.read',
  'files.write',
  'translations.review',
  'patients.read',
  'rounds.read',
];

const SPECIALIST_PERMISSIONS: readonly Permission[] = [
  ...EMR_BASE,
  'clinical.write',
  'screening.run',
  'postop.write',
  'reports.read',
];

const DATA_REGISTRATION_PERMISSIONS: readonly Permission[] = [
  ...EMR_BASE,
  'patients.write',
  'screening.run',
  'whatsapp.send',
];

const PARTNER_TEAM_PERMISSIONS: readonly Permission[] = [
  ...EMR_BASE,
  'clinical.write',
  'screening.run',
  'screening.supervise',
  'planning.manage',
  'postop.write',
  'reports.read',
];

/**
 * Screening volunteers (often one shared user): register patients, link QR cards and write the
 * chart section of their station while the patient's screening visit is in progress. Without
 * specialties, `clinical.write` alone edits nothing outside screening.
 */
const SCREENING_PERMISSIONS: readonly Permission[] = [
  ...EMR_BASE,
  'patients.write',
  'clinical.write',
  'screening.run',
  'screening.record',
];

const ORG_ADMIN_PERMISSIONS: readonly Permission[] = [
  ...new Set<Permission>([
    ...SPECIALIST_PERMISSIONS,
    ...DATA_REGISTRATION_PERMISSIONS,
    ...PARTNER_TEAM_PERMISSIONS,
    ...SCREENING_PERMISSIONS,
    'users.write',
    'roles.manage',
    'audit.read',
    'jobs.read',
    'rounds.manage',
    'catalogs.manage',
    'whatsapp.manage',
    'organizations.manage',
    'patients.delete',
  ]),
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
  { key: 'specialist', systemOnly: false, permissions: SPECIALIST_PERMISSIONS },
  { key: 'data_registration', systemOnly: false, permissions: DATA_REGISTRATION_PERMISSIONS },
  { key: 'partner_team', systemOnly: false, permissions: PARTNER_TEAM_PERMISSIONS },
  { key: 'org_admin', systemOnly: false, permissions: ORG_ADMIN_PERMISSIONS },
  { key: 'super_admin', systemOnly: false, permissions: [...ORG_ADMIN_PERMISSIONS, 'orgs.all'] },
  { key: 'screening', systemOnly: false, permissions: SCREENING_PERMISSIONS },
];
