/**
 * Side-effect module: `cli.ts` imports it first so the schemas build with the configured dialect
 * (see `driver-env.ts`).
 */
import { resolve } from 'node:path';

import { pinDbDriver } from './driver-env.js';
import { DB_PACKAGE_ROOT } from './env.js';

pinDbDriver(resolve(DB_PACKAGE_ROOT, '.env'));
