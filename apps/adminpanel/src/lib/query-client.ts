import { QueryClient } from '@tanstack/react-query';

import { ApiError } from './api.js';

/** Server state (spec §16.3). Problems below 500 are final; retries only help on 5xx and network. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          if (error instanceof ApiError && error.problem.status < 500) return false;
          return failureCount < 2;
        },
      },
    },
  });
}

export const queryClient = createQueryClient();
