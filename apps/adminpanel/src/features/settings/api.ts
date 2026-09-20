/** Typed calls of `/v1/settings` (spec §11.4). */
import { queryOptions } from '@tanstack/react-query';

import type { components } from '@mjolnir/api-client';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type Setting = components['schemas']['SettingView'];

export const settingKeys = { all: ['settings'] as const };

export function settingsQuery() {
  return queryOptions({
    queryKey: settingKeys.all,
    queryFn: () => request(api.GET('/v1/settings')),
  });
}

export const settingsApi = {
  update: (key: string, value: unknown) =>
    request(api.PUT('/v1/settings/{key}', { params: { path: { key } }, body: { value } })),
};
