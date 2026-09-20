import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import { pageOf, usePagePerf } from '@/hooks/use-page-perf';
import { createNavigationClock } from '@/lib/navigation-clock';
import { PagePerfRecorder, type ClientPerfReport } from '@/lib/page-perf';

describe('pageOf', () => {
  it('prefers the deepest handle.page and falls back to the pathname', () => {
    const matches = [
      { handle: { page: '/' } },
      { handle: { page: '/users/:id' } },
      { handle: undefined },
    ];
    expect(pageOf(matches, '/users/1')).toBe('/users/:id');
    expect(pageOf([{ handle: undefined }], '/x')).toBe('/x');
  });
});

describe('usePagePerf', () => {
  it('records render and data phases per navigation from the clock marks', async () => {
    const sent: ClientPerfReport[] = [];
    const recorder = new PagePerfRecorder({
      release: 't',
      send: async (report) => {
        sent.push(report);
      },
    });
    const recordSpy = vi.spyOn(recorder, 'record');
    const clock = createNavigationClock(() => performance.now() - 500);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    function Shell() {
      usePagePerf({ recorder, clock, thresholdMs: 100 });
      return <Outlet />;
    }
    function UsersPage() {
      const query = useQuery({
        queryKey: ['users'],
        queryFn: () => new Promise<string>((resolve) => setTimeout(() => resolve('done'), 10)),
      });
      return <p>{query.data ?? 'loading'}</p>;
    }
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: <Shell />,
          children: [
            { index: true, handle: { page: '/' }, element: <p>home</p> },
            { path: 'users/:id', handle: { page: '/users/:id' }, element: <UsersPage /> },
          ],
        },
      ],
      { initialEntries: ['/'] },
    );
    clock.mark(router.state.location.key);
    router.subscribe((state) => clock.mark(state.location.key));

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(recordSpy).toHaveBeenCalledWith(
        expect.objectContaining({ page: '/', phase: 'render' }),
      ),
    );

    await act(async () => {
      await router.navigate('/users/7');
    });
    await waitFor(() =>
      expect(recordSpy).toHaveBeenCalledWith(
        expect.objectContaining({ page: '/users/:id', phase: 'data' }),
      ),
    );
    await waitFor(() =>
      expect(recordSpy).toHaveBeenCalledWith(
        expect.objectContaining({ page: '/users/:id', phase: 'render' }),
      ),
    );
    // Every phase was slower than 100 ms because the clock started 500 ms earlier.
    await waitFor(() => expect(sent.map((report) => report.phase)).toContain('data'));
    expect(sent.every((report) => report.thresholdMs === 100 && report.release === 't')).toBe(true);
    expect(recordSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({ page: '/', phase: 'data' }),
    );
  });
});
