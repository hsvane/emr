/**
 * Request bodies of the platform scope (spec §6.5, §6.7) shared with the panel so the
 * provisioning wizard and the impersonation dialog validate exactly what the API enforces.
 */
import { type Static, Type } from '@sinclair/typebox';

import { TENANT_DB_MODES } from './dto.js';

export const SLUG_PATTERN = '^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$';

const Slug = Type.String({ pattern: SLUG_PATTERN, minLength: 3, maxLength: 63 });
const Dsn = Type.String({ minLength: 12, maxLength: 2048 });
const Locale = Type.String({ minLength: 2, maxLength: 10 });

export const CreateTenantBody = Type.Object({
  slug: Slug,
  name: Type.String({ minLength: 1, maxLength: 200 }),
  defaultLocale: Type.Optional(Locale),
  ownerEmail: Type.String({ format: 'email', maxLength: 254 }),
  dbMode: Type.Union(TENANT_DB_MODES.map((mode) => Type.Literal(mode))),
  /** Required for `external`; ignored for `managed`. */
  dsn: Type.Optional(Dsn),
  readonlyDsn: Type.Optional(Dsn),
});
export type CreateTenantBody = Static<typeof CreateTenantBody>;

export const UpdateTenantBody = Type.Object({
  name: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
  defaultLocale: Type.Optional(Locale),
  /** `null` removes the read-only replica DSN. */
  readonlyDsn: Type.Optional(Type.Union([Dsn, Type.Null()])),
});
export type UpdateTenantBody = Static<typeof UpdateTenantBody>;

export const TestDsnBody = Type.Object({ dsn: Dsn });
export type TestDsnBody = Static<typeof TestDsnBody>;

export const ImpersonateBody = Type.Object({
  reason: Type.String({ minLength: 3, maxLength: 500 }),
});
export type ImpersonateBody = Static<typeof ImpersonateBody>;
