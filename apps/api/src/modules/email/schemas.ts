import { Type, type Static } from '@sinclair/typebox';

import { EmailStatus, PaginationQuery } from '@mjolnir/schemas';

export { EmailLogEntry, TestEmailBody } from '@mjolnir/schemas';

/** `GET /v1/email/log` filters (spec §11.6): recipient or subject search, status, template. */
export const EmailLogQuery = Type.Intersect([
  PaginationQuery,
  Type.Object({
    q: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
    status: Type.Optional(EmailStatus),
    template: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
  }),
]);
export type EmailLogQuery = Static<typeof EmailLogQuery>;

/** Outcome of the test email; `error` is the provider message so the admin can fix the setup. */
export const TestEmailResult = Type.Object(
  {
    status: Type.Union([Type.Literal('sent'), Type.Literal('failed')]),
    source: Type.Union([Type.Literal('tenant'), Type.Literal('platform'), Type.Null()]),
    providerMessageId: Type.Union([Type.String(), Type.Null()]),
    error: Type.Union([Type.String(), Type.Null()]),
    /** ISO timestamp stored in `email.smtp.verified_at`, or `null` when the send failed. */
    verifiedAt: Type.Union([Type.String({ format: 'date-time' }), Type.Null()]),
  },
  { $id: 'TestEmailResult' },
);
export type TestEmailResult = Static<typeof TestEmailResult>;
