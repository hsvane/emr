/** Query definitions for the bootstrap endpoints (spec §16.1, §17.3). */
import { queryOptions } from '@tanstack/react-query';

import { isProblem, type components } from '@mjolnir/api-client';

import { api, ApiError } from './api.js';

export type PublicConfig = components['schemas']['PublicConfig'];
export type HealthReady = components['schemas']['HealthReady'];

export const queryKeys = {
  publicConfig: ['public', 'config'] as const,
  readiness: ['health', 'ready'] as const,
};

export function publicConfigQuery() {
  return queryOptions({
    queryKey: queryKeys.publicConfig,
    queryFn: async (): Promise<PublicConfig> => {
      const { data, error, response } = await api.GET('/public/config');
      if (data) return data;
      if (isProblem(error)) throw new ApiError(error);
      throw new Error(`unexpected ${response.status} from /public/config`);
    },
    staleTime: 5 * 60_000,
  });
}

export function readinessQuery() {
  return queryOptions({
    queryKey: queryKeys.readiness,
    queryFn: async (): Promise<HealthReady> => {
      const { data, error, response } = await api.GET('/health/ready');
      if (data) return data;
      // A failing readiness probe answers 503 with the same body; it is data, not an error.
      if (response.status === 503 && error && !isProblem(error)) return error;
      if (isProblem(error)) throw new ApiError(error);
      throw new Error(`unexpected ${response.status} from /health/ready`);
    },
    refetchInterval: 15_000,
    staleTime: 10_000,
  });
}
