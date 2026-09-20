/** `errorElement` of the router: render errors inside routes end here and are reported (§16.4). */
import { useEffect } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router';

import { ErrorFallback } from '@/components/error-boundary';
import { clientErrors } from '@/lib/reporting';

import { NotFoundPage } from './not-found-page.js';

export function RouteErrorPage() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;

  useEffect(() => {
    if (!notFound) clientErrors.report(error);
  }, [error, notFound]);

  if (notFound) return <NotFoundPage />;
  return <ErrorFallback />;
}
