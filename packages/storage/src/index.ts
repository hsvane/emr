import path from 'node:path';

import { createLocalDriver } from './local.js';
import { createS3Driver } from './s3.js';
import type { StorageDriver } from './types.js';

export { createLocalDriver, type LocalDriverOptions } from './local.js';
export { createS3Driver, type S3DriverOptions } from './s3.js';
export {
  assertKey,
  ObjectExistsError,
  ObjectNotFoundError,
  StorageKeyError,
  type PutOptions,
  type SignedUrlOptions,
  type StorageDriver,
  type StoredObject,
} from './types.js';

/** The `STORAGE_*` keys of `mjolnir.config` (spec §5.3) the factory reads. */
export interface StorageConfig {
  STORAGE_DRIVER: 'local' | 's3';
  STORAGE_LOCAL_ROOT: string;
  STORAGE_S3_ENDPOINT: string;
  STORAGE_S3_REGION: string;
  STORAGE_S3_BUCKET: string;
  STORAGE_S3_ACCESS_KEY: string;
  STORAGE_S3_SECRET_KEY: string;
  STORAGE_S3_FORCE_PATH_STYLE: boolean;
}

export interface CreateStorageDriverOptions {
  /**
   * Directory a relative `STORAGE_LOCAL_ROOT` resolves against (the repository root for the API
   * and worker, like `LOG_DIR`); without it the process working directory is used.
   */
  baseDir?: string;
}

export function createStorageDriver(
  config: StorageConfig,
  options: CreateStorageDriverOptions = {},
): StorageDriver {
  if (config.STORAGE_DRIVER === 's3') {
    if (!config.STORAGE_S3_BUCKET)
      throw new Error('STORAGE_S3_BUCKET is required for the s3 driver');
    return createS3Driver({
      bucket: config.STORAGE_S3_BUCKET,
      region: config.STORAGE_S3_REGION,
      ...(config.STORAGE_S3_ENDPOINT ? { endpoint: config.STORAGE_S3_ENDPOINT } : {}),
      accessKeyId: config.STORAGE_S3_ACCESS_KEY,
      secretAccessKey: config.STORAGE_S3_SECRET_KEY,
      forcePathStyle: config.STORAGE_S3_FORCE_PATH_STYLE,
    });
  }
  const root = options.baseDir
    ? path.resolve(options.baseDir, config.STORAGE_LOCAL_ROOT)
    : config.STORAGE_LOCAL_ROOT;
  return createLocalDriver({ root });
}
