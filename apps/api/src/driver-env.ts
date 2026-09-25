/**
 * Side-effect module: `main.ts` and `worker.ts` import it first so the `@mjolnir/db` schemas
 * build with the configured dialect (see `packages/db/src/driver-env.ts`).
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { pinDbDriver } from '@mjolnir/db/driver-env';

pinDbDriver(resolve(dirname(fileURLToPath(import.meta.url)), '..', '.env'));
