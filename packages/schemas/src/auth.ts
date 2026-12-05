/**
 * Request and response schemas of the auth flows (spec §9) and of the users, roles and API keys
 * routes (spec §11.1, §11.2, §9.6). Shared with the panel, whose forms validate with the same
 * schemas through `@hookform/resolvers/typebox` (spec §16.3).
 */
import { type Static, Type } from '@sinclair/typebox';

import { AiCapability } from './ai.js';
import { Id, NullableString, NullableTimestamp, PaginationQuery, Timestamp } from './common.js';
import { ApiKey, MfaMethod, MfaMethodType, type SESSION_STATES, User, UserStatus } from './dto.js';
import { DateFormat, MfaPolicy, TimeFormat } from './settings.js';
import { TranslationFeatures } from './translation.js';

/** Length rules of spec §14.3; breach and email checks happen server-side. */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 256;

export const Email = Type.String({ format: 'email', maxLength: 320 });
export const Password = Type.String({
  minLength: PASSWORD_MIN_LENGTH,
  maxLength: PASSWORD_MAX_LENGTH,
});
/** One-time codes: 6 digits for OTP, `xxxxx-xxxxx` for recovery codes. */
export const OtpCode = Type.String({ minLength: 6, maxLength: 12 });
export const OpaqueToken = Type.String({ minLength: 16, maxLength: 512 });

// --- session --------------------------------------------------------------------------------

export const SessionState = Type.Union([Type.Literal('active'), Type.Literal('pending_mfa')]);
export type SessionState = (typeof SESSION_STATES)[number];

export const SessionSummary = Type.Object(
  {
    id: Id,
    state: SessionState,
    mfaVerifiedAt: NullableTimestamp,
    createdAt: Timestamp,
    lastSeenAt: Timestamp,
    idleExpiresAt: Timestamp,
    absoluteExpiresAt: Timestamp,
    ip: NullableString,
    userAgent: NullableString,
    /** The session that issued the request. */
    current: Type.Boolean(),
  },
  { $id: 'SessionSummary' },
);
export type SessionSummary = Static<typeof SessionSummary>;

/** A method as listed to its owner: destinations are masked. */
export const MfaMethodOption = Type.Object({
  id: Id,
  type: MfaMethodType,
  destination: NullableString,
  isPrimary: Type.Boolean(),
});
export type MfaMethodOption = Static<typeof MfaMethodOption>;

export const MfaState = Type.Object({
  /** Verified methods the user can be challenged with. */
  methods: Type.Array(MfaMethodOption),
  /** The policy forces enrolment before anything else can be called. */
  enrollmentRequired: Type.Boolean(),
  policy: MfaPolicy,
  hasRecoveryCodes: Type.Boolean(),
});
export type MfaState = Static<typeof MfaState>;

// --- login / logout / me --------------------------------------------------------------------

export const LoginBody = Type.Object({
  email: Email,
  password: Type.String({ minLength: 1, maxLength: PASSWORD_MAX_LENGTH }),
});
export type LoginBody = Static<typeof LoginBody>;

export const LoginResponse = Type.Object(
  {
    state: SessionState,
    mfa: MfaState,
  },
  { $id: 'LoginResponse' },
);
export type LoginResponse = Static<typeof LoginResponse>;

export const ReauthBody = Type.Object({
  password: Type.String({ minLength: 1, maxLength: PASSWORD_MAX_LENGTH }),
});
export type ReauthBody = Static<typeof ReauthBody>;

export const Me = Type.Object(
  {
    /** `null` during impersonation: the principal is a platform admin, not a tenant user. */
    user: Type.Union([User, Type.Null()]),
    tenant: Type.Object({
      id: Id,
      slug: Type.String(),
      name: Type.String(),
      isSystem: Type.Boolean(),
    }),
    permissions: Type.Array(Type.String()),
    roles: Type.Array(Type.String()),
    locale: Type.String(),
    /** Tenant display formats (`general.date_format`, `general.time_format`, spec §16.5). */
    display: Type.Object({ dateFormat: DateFormat, timeFormat: TimeFormat }),
    session: Type.Object({
      id: Id,
      state: SessionState,
      mfaVerifiedAt: NullableTimestamp,
    }),
    mfa: MfaState,
    impersonation: Type.Union([
      Type.Object({
        platformUserId: Id,
        roleKey: Type.String(),
        expiresAt: Timestamp,
        reason: Type.String(),
      }),
      Type.Null(),
    ]),
    features: Type.Object({
      /** MFA method types a user can enrol right now. */
      mfaMethods: Type.Array(MfaMethodType),
      /**
       * AI capabilities usable in this tenant right now: enabled by the platform and the tenant,
       * supported by the driver and configured (spec §11.7). Empty hides the panel's *AI* tools.
       */
      aiCapabilities: Type.Array(AiCapability),
      /** Content translation of the tenant (spec §15.4); `enabled: false` hides every control. */
      translation: TranslationFeatures,
    }),
  },
  { $id: 'Me' },
);
export type Me = Static<typeof Me>;

export const UpdateProfileBody = Type.Object({
  name: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
  locale: Type.Optional(Type.Union([Type.String({ minLength: 2, maxLength: 10 }), Type.Null()])),
  timezone: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 64 }), Type.Null()])),
});
export type UpdateProfileBody = Static<typeof UpdateProfileBody>;

export const ChangePasswordBody = Type.Object({
  currentPassword: Type.String({ minLength: 1, maxLength: PASSWORD_MAX_LENGTH }),
  newPassword: Password,
});
export type ChangePasswordBody = Static<typeof ChangePasswordBody>;

// --- invitations and password reset ---------------------------------------------------------

export const CreateInvitationBody = Type.Object({
  email: Email,
  roleId: Id,
});
export type CreateInvitationBody = Static<typeof CreateInvitationBody>;

export const AcceptInvitationBody = Type.Object({
  token: OpaqueToken,
  name: Type.String({ minLength: 1, maxLength: 200 }),
  password: Password,
});
export type AcceptInvitationBody = Static<typeof AcceptInvitationBody>;

export const InspectInvitationBody = Type.Object({ token: OpaqueToken });
export type InspectInvitationBody = Static<typeof InspectInvitationBody>;

/** What the accept page may show before the form: only the invited address. */
export const InvitationPreview = Type.Object({ email: Email }, { $id: 'InvitationPreview' });
export type InvitationPreview = Static<typeof InvitationPreview>;

export const ForgotPasswordBody = Type.Object({ email: Email });
export type ForgotPasswordBody = Static<typeof ForgotPasswordBody>;

export const ResetPasswordBody = Type.Object({
  token: OpaqueToken,
  password: Password,
});
export type ResetPasswordBody = Static<typeof ResetPasswordBody>;

// --- MFA ------------------------------------------------------------------------------------

export const MfaChallengeBody = Type.Object({ methodId: Id });
export type MfaChallengeBody = Static<typeof MfaChallengeBody>;

export const MfaChallengeResponse = Type.Object({
  challengeId: Id,
  expiresAt: Timestamp,
});
export type MfaChallengeResponse = Static<typeof MfaChallengeResponse>;

/** Either a method code or a recovery code; the recovery path needs no method. */
export const MfaVerifyBody = Type.Object({
  methodId: Type.Optional(Id),
  code: Type.Optional(OtpCode),
  recoveryCode: Type.Optional(Type.String({ minLength: 10, maxLength: 12 })),
});
export type MfaVerifyBody = Static<typeof MfaVerifyBody>;

export const MfaVerifyResponse = Type.Object({
  state: SessionState,
  mfaVerifiedAt: Timestamp,
  /** Present when an enrolment just produced the user's first set of recovery codes. */
  recoveryCodes: Type.Optional(Type.Array(Type.String())),
});
export type MfaVerifyResponse = Static<typeof MfaVerifyResponse>;

export const EnrollMfaBody = Type.Object({
  type: MfaMethodType,
  /** E.164 number for `whatsapp`; ignored for the other types. */
  destination: Type.Optional(Type.String({ minLength: 3, maxLength: 320 })),
});
export type EnrollMfaBody = Static<typeof EnrollMfaBody>;

export const EnrollMfaResponse = Type.Object({
  method: MfaMethod,
  /** TOTP only: the `otpauth://` URI, its QR as a data URL and the manual base32 key. */
  totp: Type.Optional(
    Type.Object({ uri: Type.String(), qrDataUrl: Type.String(), manualKey: Type.String() }),
  ),
  /** Email and WhatsApp: the challenge that was just sent. */
  challenge: Type.Optional(MfaChallengeResponse),
});
export type EnrollMfaResponse = Static<typeof EnrollMfaResponse>;

export const RecoveryCodesResponse = Type.Object({
  codes: Type.Array(Type.String()),
});
export type RecoveryCodesResponse = Static<typeof RecoveryCodesResponse>;

// --- users ----------------------------------------------------------------------------------

export const UserWithRoles = Type.Composite(
  [User, Type.Object({ roles: Type.Array(Type.String()) })],
  { $id: 'UserWithRoles' },
);
export type UserWithRoles = Static<typeof UserWithRoles>;

export const ListUsersQuery = Type.Composite([
  PaginationQuery,
  Type.Object({
    status: Type.Optional(UserStatus),
    /** Matches email or name, case-insensitively. */
    q: Type.Optional(Type.String({ maxLength: 200 })),
  }),
]);
export type ListUsersQuery = Static<typeof ListUsersQuery>;

export const UpdateUserBody = Type.Object({
  name: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
  locale: Type.Optional(Type.Union([Type.String({ minLength: 2, maxLength: 10 }), Type.Null()])),
  timezone: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 64 }), Type.Null()])),
  /** `active` or `disabled`; `invited` is only ever set by the invitation flow. */
  status: Type.Optional(Type.Union([Type.Literal('active'), Type.Literal('disabled')])),
  /** Role keys; replaces the current assignment. */
  roles: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 64 }), { maxItems: 50 })),
});
export type UpdateUserBody = Static<typeof UpdateUserBody>;

/**
 * An administrator creates an account directly, with its password (no invitation email). The
 * user signs in right away; the password is checked against the policy (spec §14.3).
 */
export const CreateUserBody = Type.Object({
  email: Email,
  name: Type.String({ minLength: 1, maxLength: 200 }),
  password: Password,
  /** Role keys, as in `UpdateUserBody`. */
  roles: Type.Array(Type.String({ minLength: 1, maxLength: 64 }), { minItems: 1, maxItems: 50 }),
});
export type CreateUserBody = Static<typeof CreateUserBody>;

/** An administrator sets another user's password; the user's sessions are revoked. */
export const SetUserPasswordBody = Type.Object({ password: Password });
export type SetUserPasswordBody = Static<typeof SetUserPasswordBody>;

/** Response of an avatar upload (multipart `file`): the signed URL of the stored picture. */
export const Avatar = Type.Object({ avatarUrl: Type.String() }, { $id: 'Avatar' });
export type Avatar = Static<typeof Avatar>;

// --- roles ----------------------------------------------------------------------------------

export const RoleKey = Type.String({ pattern: '^[a-z][a-z0-9_]{1,63}$' });

export const CreateRoleBody = Type.Object({
  key: RoleKey,
  name: Type.String({ minLength: 1, maxLength: 120 }),
  description: Type.Optional(Type.Union([Type.String({ maxLength: 500 }), Type.Null()])),
  permissions: Type.Array(Type.String(), { maxItems: 200 }),
});
export type CreateRoleBody = Static<typeof CreateRoleBody>;

export const UpdateRoleBody = Type.Object({
  name: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
  description: Type.Optional(Type.Union([Type.String({ maxLength: 500 }), Type.Null()])),
  permissions: Type.Optional(Type.Array(Type.String(), { maxItems: 200 })),
});
export type UpdateRoleBody = Static<typeof UpdateRoleBody>;

// --- API keys -------------------------------------------------------------------------------

export const CreateApiKeyBody = Type.Object({
  name: Type.String({ minLength: 1, maxLength: 120 }),
  scopes: Type.Array(Type.String(), { minItems: 1, maxItems: 200 }),
  expiresAt: Type.Optional(Type.Union([Timestamp, Type.Null()])),
});
export type CreateApiKeyBody = Static<typeof CreateApiKeyBody>;

/** The only response that ever carries the key itself. */
export const CreatedApiKey = Type.Composite([ApiKey, Type.Object({ key: Type.String() })], {
  $id: 'CreatedApiKey',
});
export type CreatedApiKey = Static<typeof CreatedApiKey>;
