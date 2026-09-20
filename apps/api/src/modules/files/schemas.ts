import { Type, type Static } from '@sinclair/typebox';

import { FileVisibility, Id, NullableTimestamp, PaginationQuery } from '@mjolnir/schemas';

export { FileRecord } from '@mjolnir/schemas';

/** `GET /v1/files` filters (spec §11.5): name search, MIME prefix, visibility, owner. */
export const FileListQuery = Type.Intersect([
  PaginationQuery,
  Type.Object({
    q: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
    /** Exact MIME type or a prefix such as `image/`. */
    mime: Type.Optional(Type.String({ minLength: 1, maxLength: 255 })),
    visibility: Type.Optional(FileVisibility),
    ownerId: Type.Optional(Id),
    /** Soft-deleted files (waiting for the purge) are hidden unless asked for. */
    includeDeleted: Type.Optional(Type.Boolean()),
  }),
]);
export type FileListQuery = Static<typeof FileListQuery>;

export const Disposition = Type.Union([Type.Literal('inline'), Type.Literal('attachment')]);
export type Disposition = Static<typeof Disposition>;

export const FileUrlQuery = Type.Object({ disposition: Type.Optional(Disposition) });
export type FileUrlQuery = Static<typeof FileUrlQuery>;

/** `GET /v1/files/:id/url`: `expiresAt` is `null` for the long-lived URL of a public file. */
export const FileUrl = Type.Object(
  {
    url: Type.String(),
    disposition: Disposition,
    expiresAt: NullableTimestamp,
  },
  { $id: 'FileUrl' },
);
export type FileUrl = Static<typeof FileUrl>;

export const UpdateFileBody = Type.Object({ visibility: FileVisibility });
export type UpdateFileBody = Static<typeof UpdateFileBody>;

/** Multipart field `visibility` next to the `file` part; defaults to `private`. */
export const UploadFields = Type.Object({ visibility: Type.Optional(FileVisibility) });
export type UploadFields = Static<typeof UploadFields>;

export const TokenParams = Type.Object({ token: Type.String({ minLength: 1, maxLength: 1024 }) });
