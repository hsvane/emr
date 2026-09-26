/** Imported first by `cli.ts`: selects the dialect from `packages/db/.env` (see `driver.ts`). */
import { resolve } from 'node:path';

import { useDbDriverFrom } from './driver.js';
import { DB_PACKAGE_ROOT } from './env.js';

useDbDriverFrom(resolve(DB_PACKAGE_ROOT, '.env'));
