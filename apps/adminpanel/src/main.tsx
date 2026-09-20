import './index.css';

import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';

import { createRouter } from './app/routes.js';
import { ErrorBoundary } from './components/error-boundary.js';
import { StepUpProvider } from './features/auth/step-up.js';
import { TenantNotFoundPage } from './features/errors/tenant-not-found-page.js';
import { initI18n } from './i18n/index.js';
import { tenantLocation, tenantLocationInput } from './lib/api.js';
import { navigationClock } from './lib/navigation-clock.js';
import { queryClient } from './lib/query-client.js';
import { clientErrors } from './lib/reporting.js';
import { rootRedirect } from './lib/tenancy.js';

clientErrors.install();

async function bootstrap(): Promise<void> {
  await initI18n();

  const container = document.getElementById('root');
  if (!container) throw new Error('missing #root element');
  const root = createRoot(container);

  if (tenantLocation.source === 'none') {
    // The bare root of a path-resolved deployment belongs to the system tenant (§16.1).
    const redirect = rootRedirect(tenantLocationInput);
    if (redirect) {
      window.location.replace(redirect + window.location.search + window.location.hash);
      return;
    }
    root.render(
      <StrictMode>
        <Suspense>
          <TenantNotFoundPage />
        </Suspense>
      </StrictMode>,
    );
    return;
  }

  const router = createRouter(tenantLocation.basename);
  // Mark the start of every navigation before React renders the new route (usePagePerf).
  navigationClock.mark(router.state.location.key);
  router.subscribe((state) => navigationClock.mark(state.location.key));

  root.render(
    <StrictMode>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <Suspense>
            <StepUpProvider>
              <RouterProvider router={router} />
            </StepUpProvider>
          </Suspense>
        </QueryClientProvider>
      </ErrorBoundary>
    </StrictMode>,
  );
}

bootstrap().catch((error: unknown) => {
  clientErrors.report(error);
  throw error;
});
