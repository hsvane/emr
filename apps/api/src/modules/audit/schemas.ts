import { Type, type Static } from '@sinclair/typebox';

import { AuditActorType, Id, PaginationQuery, Timestamp } from '@mjolnir/schemas';

export { AuditEntry } from '@mjolnir/schemas';

/** `GET /v1/audit` filters (spec §11.3): actor, action, entity and date range. */
export const AuditListQuery = Type.Intersect([
  PaginationQuery,
  Type.Object({
    actorType: Type.Optional(AuditActorType),
    actorId: Type.Optional(Id),
    action: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
    entityType: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
    entityId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
    from: Type.Optional(Timestamp),
    to: Type.Optional(Timestamp),
  }),
]);
export type AuditListQuery = Static<typeof AuditListQuery>;
