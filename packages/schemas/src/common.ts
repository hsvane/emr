/**
 * Building blocks shared by every DTO: ids, timestamps and cursor pagination (spec §10.4).
 */
import { type TSchema, Type } from '@sinclair/typebox';

/** UUIDv7 primary keys (spec §7.7). */
export const Id = Type.String({ format: 'uuid' });

/** ISO-8601 timestamps; repositories serialize `Date` columns with `toISOString()`. */
export const Timestamp = Type.String({ format: 'date-time' });

export const NullableTimestamp = Type.Union([Timestamp, Type.Null()]);

export const NullableString = Type.Union([Type.String(), Type.Null()]);

export const NullableId = Type.Union([Id, Type.Null()]);

export const PAGINATION_DEFAULT_LIMIT = 50;
export const PAGINATION_MAX_LIMIT = 200;

/** `?limit=50&cursor=<opaque>`; the cursor is signed with `SECURITY_STATE_SECRET`. */
export const PaginationQuery = Type.Object({
  limit: Type.Optional(
    Type.Integer({ minimum: 1, maximum: PAGINATION_MAX_LIMIT, default: PAGINATION_DEFAULT_LIMIT }),
  ),
  cursor: Type.Optional(Type.String({ minLength: 1, maxLength: 512 })),
});

/** Response envelope of every list route: `{ items, nextCursor }`. */
export function Paginated<T extends TSchema>(item: T) {
  return Type.Object({
    items: Type.Array(item),
    nextCursor: Type.Union([Type.String(), Type.Null()]),
  });
}
