/**
 * DTOs of the tables the API exposes (spec §7.5, §7.6, §7.7). Repositories map rows to these
 * shapes and never leak Drizzle row types; routes serialize responses from them. Secrets
 * (`password_hash`, `key_hash`, `token_hash`, `secret_enc`, `db_url_enc`, …) are never part of a
 * DTO.
 */
import { type Static, type TLiteral, type TUnion, Type } from '@sinclair/typebox';

import { Id, NullableId, NullableString, NullableTimestamp, Timestamp } from './common.js';

/** A union of string literals whose static type is the literal union, not `string`. */
const Enum = <const T extends readonly string[]>(values: T) =>
  Type.Union(values.map((value) => Type.Literal(value))) as TUnion<TLiteral<T[number]>[]>;

// --- tenant schema ------------------------------------------------------------------------

export const USER_STATUSES = ['active', 'invited', 'disabled'] as const;
export const UserStatus = Enum(USER_STATUSES);

export const User = Type.Object(
  {
    id: Id,
    email: Type.String({ format: 'email' }),
    emailVerifiedAt: NullableTimestamp,
    name: Type.String(),
    locale: NullableString,
    timezone: NullableString,
    status: UserStatus,
    lastLoginAt: NullableTimestamp,
    /** Signed, short-lived URL of the profile picture (spec §11.1); `null` without one. */
    avatarUrl: NullableString,
    createdAt: Timestamp,
    updatedAt: Timestamp,
  },
  { $id: 'User' },
);
export type User = Static<typeof User>;

export const Role = Type.Object(
  {
    id: Id,
    key: Type.String(),
    name: Type.String(),
    description: NullableString,
    isSystem: Type.Boolean(),
    permissions: Type.Array(Type.String()),
    createdAt: Timestamp,
    updatedAt: Timestamp,
  },
  { $id: 'Role' },
);
export type Role = Static<typeof Role>;

export const Invitation = Type.Object(
  {
    id: Id,
    email: Type.String({ format: 'email' }),
    roleId: Id,
    invitedBy: NullableId,
    expiresAt: Timestamp,
    acceptedAt: NullableTimestamp,
    createdAt: Timestamp,
  },
  { $id: 'Invitation' },
);
export type Invitation = Static<typeof Invitation>;

export const ApiKey = Type.Object(
  {
    id: Id,
    name: Type.String(),
    prefix: Type.String(),
    scopes: Type.Array(Type.String()),
    createdBy: NullableId,
    lastUsedAt: NullableTimestamp,
    expiresAt: NullableTimestamp,
    revokedAt: NullableTimestamp,
    createdAt: Timestamp,
  },
  { $id: 'ApiKey' },
);
export type ApiKey = Static<typeof ApiKey>;

export const MFA_METHOD_TYPES = ['totp', 'email', 'whatsapp'] as const;
export const MfaMethodType = Enum(MFA_METHOD_TYPES);
export type MfaMethodType = Static<typeof MfaMethodType>;

export const MfaMethod = Type.Object(
  {
    id: Id,
    userId: Id,
    type: MfaMethodType,
    destination: NullableString,
    verifiedAt: NullableTimestamp,
    isPrimary: Type.Boolean(),
    createdAt: Timestamp,
  },
  { $id: 'MfaMethod' },
);
export type MfaMethod = Static<typeof MfaMethod>;

export const MFA_CHALLENGE_PURPOSES = ['login', 'step_up', 'enroll'] as const;

export const Setting = Type.Object(
  {
    key: Type.String(),
    /** `null` when the value is a masked secret. */
    value: Type.Unknown(),
    secret: Type.Boolean(),
    updatedBy: NullableId,
    updatedAt: Timestamp,
  },
  { $id: 'Setting' },
);
export type Setting = Static<typeof Setting>;

export const AUDIT_ACTOR_TYPES = ['user', 'api_key', 'impersonation', 'system'] as const;
export const AuditActorType = Enum(AUDIT_ACTOR_TYPES);
export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number];

export const AuditEntry = Type.Object(
  {
    id: Id,
    actorType: AuditActorType,
    actorId: NullableId,
    impersonatorId: NullableId,
    action: Type.String(),
    entityType: Type.String(),
    entityId: NullableString,
    before: Type.Unknown(),
    after: Type.Unknown(),
    ip: NullableString,
    userAgent: NullableString,
    requestId: NullableString,
    createdAt: Timestamp,
  },
  { $id: 'AuditEntry' },
);
export type AuditEntry = Static<typeof AuditEntry>;

export const FILE_VISIBILITIES = ['private', 'public'] as const;
export const FileVisibility = Enum(FILE_VISIBILITIES);

export const FileRecord = Type.Object(
  {
    id: Id,
    storageDriver: Type.String(),
    originalName: Type.String(),
    mime: Type.String(),
    size: Type.Integer({ minimum: 0 }),
    sha256: Type.String(),
    visibility: FileVisibility,
    ownerId: NullableId,
    createdAt: Timestamp,
    deletedAt: NullableTimestamp,
  },
  { $id: 'FileRecord' },
);
export type FileRecord = Static<typeof FileRecord>;

export const EMAIL_STATUSES = ['queued', 'sent', 'failed'] as const;
export const EmailStatus = Enum(EMAIL_STATUSES);

export const EmailLogEntry = Type.Object(
  {
    id: Id,
    to: Type.String(),
    subject: Type.String(),
    template: Type.String(),
    locale: Type.String(),
    status: EmailStatus,
    providerMessageId: NullableString,
    error: NullableString,
    createdAt: Timestamp,
    sentAt: NullableTimestamp,
  },
  { $id: 'EmailLogEntry' },
);
export type EmailLogEntry = Static<typeof EmailLogEntry>;

/** `POST /v1/email/test` (spec §11.6). */
export const TestEmailBody = Type.Object({
  to: Type.String({ format: 'email', maxLength: 254 }),
});
export type TestEmailBody = Static<typeof TestEmailBody>;

// --- platform schema ----------------------------------------------------------------------

export const TENANT_STATUSES = [
  'provisioning',
  'active',
  'suspended',
  'deleting',
  'deleted',
] as const;
export const TenantStatus = Enum(TENANT_STATUSES);
export type TenantStatus = Static<typeof TenantStatus>;

export const TENANT_DB_MODES = ['managed', 'external'] as const;
export const TenantDbMode = Enum(TENANT_DB_MODES);

export const Tenant = Type.Object(
  {
    id: Id,
    slug: Type.String(),
    name: Type.String(),
    status: TenantStatus,
    dbMode: TenantDbMode,
    schemaVersion: Type.Integer({ minimum: 0 }),
    defaultLocale: Type.String(),
    isSystem: Type.Boolean(),
    createdAt: Timestamp,
    suspendedAt: NullableTimestamp,
    deletedAt: NullableTimestamp,
  },
  { $id: 'Tenant' },
);
export type Tenant = Static<typeof Tenant>;

export const MIGRATION_RUN_KINDS = ['provision', 'migrate', 'deprovision'] as const;
export const MIGRATION_RUN_STATUSES = ['running', 'succeeded', 'failed'] as const;

export const TenantMigrationRun = Type.Object(
  {
    id: Id,
    tenantId: Id,
    kind: Enum(MIGRATION_RUN_KINDS),
    step: NullableString,
    fromVersion: Type.Integer({ minimum: 0 }),
    toVersion: Type.Integer({ minimum: 0 }),
    status: Enum(MIGRATION_RUN_STATUSES),
    error: NullableString,
    startedAt: Timestamp,
    finishedAt: NullableTimestamp,
  },
  { $id: 'TenantMigrationRun' },
);
export type TenantMigrationRun = Static<typeof TenantMigrationRun>;

export const SESSION_STATES = ['active', 'pending_mfa'] as const;

export const ImpersonationSession = Type.Object(
  {
    id: Id,
    platformUserId: Id,
    tenantId: Id,
    sessionId: Id,
    roleKey: Type.String(),
    reason: Type.String(),
    startedAt: Timestamp,
    endedAt: NullableTimestamp,
    endReason: NullableString,
  },
  { $id: 'ImpersonationSession' },
);
export type ImpersonationSession = Static<typeof ImpersonationSession>;

export const EncryptionKey = Type.Object(
  {
    kid: Type.String(),
    createdAt: Timestamp,
    retiredAt: NullableTimestamp,
    rotatedBy: NullableId,
  },
  { $id: 'EncryptionKey' },
);
export type EncryptionKey = Static<typeof EncryptionKey>;
