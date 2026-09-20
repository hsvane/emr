/**
 * Route table (spec §16.2). `handle.page` is the route pattern reported by `usePagePerf`; keep it
 * free of parameter values so slow-page reports aggregate per page.
 */
import { createBrowserRouter, type RouteObject } from 'react-router';

import { AppShell } from '@/components/layout/app-shell';
import { NotFoundPage } from '@/features/errors/not-found-page';
import { RouteErrorPage } from '@/features/errors/route-error-page';
import { HomePage } from '@/features/home/home-page';

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppShell />,
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, handle: { page: '/' }, element: <HomePage /> },
      { path: '*', handle: { page: '/404' }, element: <NotFoundPage /> },
    ],
  },
];

export function createRouter(basename: string) {
  return createBrowserRouter(routes, { basename });
}
