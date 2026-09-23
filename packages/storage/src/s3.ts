/**
 * S3-compatible driver (spec §11.5): AWS S3, MinIO, R2 and friends through the AWS SDK v3 with an
 * optional custom endpoint and path-style addressing. Downloads are served by pre-signed GET URLs
 * so object bytes never pass through the API.
 */
import { Readable } from 'node:stream';

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

import {
  assertKey,
  ObjectExistsError,
  ObjectNotFoundError,
  type StorageDriver,
  type StoredObject,
} from './types.js';

export interface S3DriverOptions {
  bucket: string;
  region: string;
  endpoint?: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle?: boolean;
}

function isNotFound(error: unknown): boolean {
  return (
    error instanceof S3ServiceException &&
    (error.name === 'NoSuchKey' ||
      error.name === 'NotFound' ||
      error.$metadata.httpStatusCode === 404)
  );
}

/** RFC 6266 disposition with a UTF-8 encoded file name. */
function contentDisposition(disposition: 'inline' | 'attachment', filename?: string): string {
  if (!filename) return disposition;
  return `${disposition}; filename*=UTF-8${"''"}${encodeURIComponent(filename)}`;
}

export function createS3Driver(options: S3DriverOptions): StorageDriver {
  const client = new S3Client({
    region: options.region,
    ...(options.endpoint ? { endpoint: options.endpoint } : {}),
    forcePathStyle: options.forcePathStyle === true,
    credentials: { accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey },
  });
  const Bucket = options.bucket;

  return {
    kind: 's3',
    async put(key, body, putOptions) {
      assertKey(key);
      // Streams of unknown length would need a multipart upload; callers buffer or pass `size`.
      try {
        await client.send(
          new PutObjectCommand({
            Bucket,
            Key: key,
            Body: body,
            ContentType: putOptions.contentType,
            ...(putOptions.size !== undefined ? { ContentLength: putOptions.size } : {}),
            // Conditional write: S3 and MinIO answer 412 when the key is already taken.
            ...(putOptions.overwrite ? {} : { IfNoneMatch: '*' }),
          }),
        );
      } catch (error) {
        if (
          (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 412
        ) {
          throw new ObjectExistsError(key);
        }
        throw error;
      }
    },
    async get(key): Promise<StoredObject> {
      assertKey(key);
      try {
        const result = await client.send(new GetObjectCommand({ Bucket, Key: key }));
        const stream =
          result.Body instanceof Readable
            ? result.Body
            : Readable.fromWeb(result.Body?.transformToWebStream() as never);
        return { stream, contentType: result.ContentType, size: result.ContentLength };
      } catch (error) {
        if (isNotFound(error)) throw new ObjectNotFoundError(key);
        throw error;
      }
    },
    async delete(key) {
      assertKey(key);
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },
    async exists(key) {
      assertKey(key);
      try {
        await client.send(new HeadObjectCommand({ Bucket, Key: key }));
        return true;
      } catch (error) {
        if (isNotFound(error)) return false;
        throw error;
      }
    },
    async signedUrl(key, urlOptions) {
      assertKey(key);
      return getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket,
          Key: key,
          ResponseContentDisposition: contentDisposition(
            urlOptions.disposition ?? 'inline',
            urlOptions.filename,
          ),
          ...(urlOptions.contentType ? { ResponseContentType: urlOptions.contentType } : {}),
        }),
        { expiresIn: urlOptions.expiresIn },
      );
    },
  };
}
