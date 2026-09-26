/**
 * Imported first by `main.ts` and `worker.ts`: selects the database dialect from `apps/api/.env`
 * before any `@mjolnir/db` table definition loads (see `packages/db/src/driver.ts`).
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { useDbDriverFrom } from '@mjolnir/db/driver';

useDbDriverFrom(resolve(dirname(fileURLToPath(import.meta.url)), '..', '.env'));
