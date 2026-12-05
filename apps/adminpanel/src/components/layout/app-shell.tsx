/** Layout of every tenant page: sidebar, header and the routed content (spec §16.2). */
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';

import { ErrorBoundary } from '@/components/error-boundary';
import { OrgProvider } from '@/features/emr/org-context';
import { usePagePerf } from '@/hooks/use-page-perf';
import { env } from '@/lib/env';
import { navigationClock } from '@/lib/navigation-clock';
import { publicConfigQuery } from '@/lib/queries';
import { clientErrors, pagePerf } from '@/lib/reporting';

import { Header, usePersistLocale } from './header.js';
import { ImpersonationBanner } from './impersonation-banner.js';
import { Sidebar } from './sidebar.js';

export function AppShell() {
  const { t } = useTranslation();
  const config = useQuery(publicConfigQuery());
  usePagePerf({
    recorder: pagePerf,
    clock: navigationClock,
    thresholdMs: config.data?.perf.slowPageMs,
  });
  const reportErrors = config.data?.clientErrors.enabled;
  useEffect(() => {
    if (reportErrors !== undefined) clientErrors.setEnabled(reportErrors);
  }, [reportErrors]);
  const appName = config.data?.tenant.name ?? env.appName;
  const persistLocale = usePersistLocale();

  return (
    <OrgProvider>
      <div className="flex min-h-svh">
        <a
          href="#main"
          className="bg-background focus:ring-ring sr-only z-50 rounded-md px-3 py-2 focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:ring-2"
        >
          {t('nav.skip_to_content')}
        </a>
        <Sidebar appName={appName} className="hidden md:flex" onLocaleChange={persistLocale} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Header appName={appName} onLocaleChange={persistLocale} />
          <ImpersonationBanner />
          <main id="main" className="flex-1 p-4 md:p-6">
            <ErrorBoundary>
              <Outlet />
            </ErrorBoundary>
          </main>
        </div>
      </div>
    </OrgProvider>
  );
}
