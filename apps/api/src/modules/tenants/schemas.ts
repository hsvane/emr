/**
 * Request and response schemas of the tenants module (spec §6.5, §6.6, §17.3). The shared DTOs
 * (`Tenant`, `TenantMigrationRun`, `ImpersonationSession`) live in `@mjolnir/schemas`; the
 * composite shapes below are only produced by `/platform/tenants/*`.
 */
import { type Static, Type } from '@sinclair/typebox';

import {
  Id,
  NullableString,
  NullableTimestamp,
  TENANT_STATUSES,
  Tenant,
  TenantMigrationRun,
  Timestamp,
} from '@mjolnir/schemas';

import { ref } from '../../lib/schemas.js';

// The request bodies are shared with the panel forms (`@mjolnir/schemas/platform`).
export {
  CreateTenantBody,
  ImpersonateBody,
  SLUG_PATTERN,
  TestDsnBody,
  UpdateTenantBody,
} from '@mjolnir/schemas';

export const TenantIdParams = Type.Object({ id: Id });
export type TenantIdParams = Static<typeof TenantIdParams>;

export const TenantsQuery = Type.Object({
  status: Type.Optional(Type.Union(TENANT_STATUSES.map((status) => Type.Literal(status)))),
  q: Type.Optional(Type.String({ maxLength: 100 })),
});
export type TenantsQuery = Static<typeof TenantsQuery>;

export const DsnCheckResult = Type.Object({
  ok: Type.Boolean(),
  content: Type.Union([Type.Literal('empty'), Type.Literal('mjolnir'), Type.Literal('foreign')]),
  schemaVersion: Type.Union([Type.Integer(), Type.Null()]),
  canCreate: Type.Boolean(),
  serverVersion: NullableString,
  error: NullableString,
});
export type DsnCheckResult = Static<typeof DsnCheckResult>;

export const TenantDetail = Type.Object({
  tenant: ref(Tenant),
  requiredSchemaVersion: Type.Integer({ minimum: 0 }),
  schemaBehind: Type.Boolean(),
  hasReadonlyDsn: Type.Boolean(),
  /** The failing provisioning step, when the tenant is stuck in `provisioning`. */
  failedStep: NullableString,
  runs: Type.Array(ref(TenantMigrationRun)),
  activeImpersonations: Type.Integer({ minimum: 0 }),
});
export type TenantDetail = Static<typeof TenantDetail>;

export const ImpersonationStarted = Type.Object({
  id: Id,
  tenantId: Id,
  roleKey: Type.String(),
  expiresAt: Timestamp,
  /** Where the panel of the tenant lives in the current topology. */
  panelUrl: Type.String(),
});
export type ImpersonationStarted = Static<typeof ImpersonationStarted>;

export const TenantHealthEntry = Type.Object({
  id: Id,
  slug: Type.String(),
  status: Type.Union(TENANT_STATUSES.map((status) => Type.Literal(status))),
  schemaVersion: Type.Integer({ minimum: 0 }),
  schemaBehind: Type.Boolean(),
  /** `ok` when `SELECT 1` succeeded, `skipped` when the tenant is not served. */
  database: Type.Union([Type.Literal('ok'), Type.Literal('error'), Type.Literal('skipped')]),
  latencyMs: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
  error: NullableString,
  checkedAt: Timestamp,
});

export const TenantsHealth = Type.Object({
  requiredSchemaVersion: Type.Integer({ minimum: 0 }),
  tenants: Type.Array(TenantHealthEntry),
  lastMigrationAt: NullableTimestamp,
});
export type TenantsHealth = Static<typeof TenantsHealth>;
