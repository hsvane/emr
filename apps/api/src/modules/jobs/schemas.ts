/**
 * Route-local schemas of the jobs module (spec §12.5–§12.7); the DTOs live in `@mjolnir/schemas`.
 */
import { type Static, Type } from '@sinclair/typebox';

import {
  CronExpression,
  Id,
  PaginationQuery,
  TASK_STATUSES,
  TENANT_EVENT_KINDS,
  TimezoneName,
} from '@mjolnir/schemas';

export const CronKeyParams = Type.Object({ key: Type.String({ minLength: 2, maxLength: 63 }) });
export type CronKeyParams = Static<typeof CronKeyParams>;

export const IdParams = Type.Object({ id: Id });
export type IdParams = Static<typeof IdParams>;

export const DeadLetterParams = Type.Object({ id: Type.String({ minLength: 1, maxLength: 200 }) });
export type DeadLetterParams = Static<typeof DeadLetterParams>;

export const CronPreviewBody = Type.Object({
  schedule: CronExpression,
  timezone: Type.Optional(TimezoneName),
});
export type CronPreviewBody = Static<typeof CronPreviewBody>;

export const TaskListQuery = Type.Composite([
  PaginationQuery,
  Type.Object({
    status: Type.Optional(Type.Union(TASK_STATUSES.map((status) => Type.Literal(status)))),
    taskKey: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
  }),
]);
export type TaskListQuery = Static<typeof TaskListQuery>;

export const EventsQuery = Type.Object({
  /** Comma-separated subset of `crons,tasks,settings`; every kind when absent. */
  topics: Type.Optional(Type.String({ maxLength: 64 })),
});
export type EventsQuery = Static<typeof EventsQuery>;

export const EVENT_KINDS = TENANT_EVENT_KINDS;
