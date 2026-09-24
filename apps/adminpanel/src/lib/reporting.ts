/** Singletons behind §16.4: the error reporter and the page performance recorder. */
import { i18n } from '@/i18n';

import { api } from './api.js';
import { createClientErrorReporter, sendClientError } from './client-errors.js';
import { env } from './env.js';
import { PagePerfRecorder, sendClientPerf } from './page-perf.js';

export const clientErrors = createClientErrorReporter({
  // On until `/public/config` says otherwise (`AppShell` applies it); the API drops them anyway.
  enabled: true,
  release: env.release,
  locale: () => i18n.language ?? env.locales.default,
  send: sendClientError(api),
});

export const pagePerf = new PagePerfRecorder({
  release: env.release,
  send: sendClientPerf(api),
});
