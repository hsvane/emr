/**
 * Typed calls of `/v1/files` (spec §11.5). Uploads use `XMLHttpRequest` because `fetch` reports
 * no upload progress; the request mirrors what `createApiClient` sends (CSRF header, tenant hint,
 * cookies, `Accept-Language`) so the API treats it exactly like every other panel call.
 */
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';

import {
  isProblem,
  REQUESTED_WITH_HEADER,
  REQUESTED_WITH_VALUE,
  TENANT_HEADER,
  type components,
} from '@mjolnir/api-client';

import { api, ApiError, currentAcceptLanguage, tenantLocation } from '@/lib/api';
import { env } from '@/lib/env';
import { NetworkError, request } from '@/lib/request';

export type FileRecord = components['schemas']['FileRecord'];
export type FileVisibility = FileRecord['visibility'];
export type FileUrl = components['schemas']['FileUrl'];

export interface FileFilters {
  q?: string | undefined;
  mime?: string | undefined;
  visibility?: FileVisibility | undefined;
}

export const fileKeys = {
  all: ['files'] as const,
  list: (filters: FileFilters) => ['files', 'list', filters] as const,
  url: (id: string) => ['files', 'url', id] as const,
};

export function filesQuery(filters: FileFilters) {
  return infiniteQueryOptions({
    queryKey: fileKeys.list(filters),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      request(
        api.GET('/v1/files', {
          params: {
            query: {
              limit: 50,
              ...(filters.q ? { q: filters.q } : {}),
              ...(filters.mime ? { mime: filters.mime } : {}),
              ...(filters.visibility ? { visibility: filters.visibility } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** A URL for the file; inline links are short-lived, so the query is not cached for long. */
export function fileUrlQuery(id: string) {
  return queryOptions({
    queryKey: fileKeys.url(id),
    queryFn: () =>
      request(
        api.GET('/v1/files/{id}/url', {
          params: { path: { id }, query: { disposition: 'inline' } },
        }),
      ),
    staleTime: 30_000,
  });
}

export const filesApi = {
  url: (id: string, disposition: 'inline' | 'attachment') =>
    request(api.GET('/v1/files/{id}/url', { params: { path: { id }, query: { disposition } } })),
  setVisibility: (id: string, visibility: FileVisibility) =>
    request(api.PATCH('/v1/files/{id}', { params: { path: { id } }, body: { visibility } })),
  remove: (id: string) => request(api.DELETE('/v1/files/{id}', { params: { path: { id } } })),
};

export interface UploadOptions {
  visibility?: FileVisibility;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/** Uploads one file and resolves with its record; rejects with `ApiError` on a Problem body. */
export function uploadFile(file: File, options: UploadOptions = {}): Promise<FileRecord> {
  const form = new FormData();
  if (options.visibility) form.append('visibility', options.visibility);
  // `file` is appended last: the API reads the fields that precede it before the stream.
  form.append('file', file, file.name);
  return sendMultipart<FileRecord>('POST', '/v1/files', form, options);
}

/**
 * Sends a multipart form to the API with progress (other multipart endpoints, such as avatars,
 * use it too); resolves with the JSON body, rejects with `ApiError` on a Problem body.
 */
export function sendMultipart<T>(
  method: 'POST' | 'PUT',
  path: string,
  form: FormData,
  options: Pick<UploadOptions, 'onProgress' | 'signal'> = {},
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, `${env.apiUrl}${path}`);
    xhr.withCredentials = true;
    xhr.responseType = 'json';
    xhr.setRequestHeader(REQUESTED_WITH_HEADER, REQUESTED_WITH_VALUE);
    xhr.setRequestHeader('Accept-Language', currentAcceptLanguage());
    if (tenantLocation.slug) xhr.setRequestHeader(TENANT_HEADER, tenantLocation.slug);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && options.onProgress) {
        options.onProgress(event.total === 0 ? 1 : event.loaded / event.total);
      }
    };
    xhr.onerror = () => reject(new NetworkError(new TypeError('upload failed')));
    xhr.onabort = () => reject(new DOMException('upload aborted', 'AbortError'));
    xhr.onload = () => {
      const body: unknown = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(body as T);
      } else if (isProblem(body)) {
        reject(new ApiError(body));
      } else {
        reject(new Error(`unexpected ${xhr.status} from ${xhr.responseURL}`));
      }
    };
    options.signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}
