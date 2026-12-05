/**
 * Shared Cleft Care EMR queries of the panel (plan/14): the caller's organizations and
 * specialties (`/v1/me/emr`), the coded catalogs with per-language labels, and ICD-10 lookup.
 * Feature folders build on these instead of fetching the same lists again.
 */
import { queryOptions } from '@tanstack/react-query';

import type { components } from '@mjolnir/api-client';
import type { CatalogName } from '@mjolnir/schemas';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type Organization = components['schemas']['Organization'];
export type CatalogEntry = components['schemas']['CatalogEntry'];
export type EmrMe = Awaited<ReturnType<typeof fetchEmrMe>>;
export type Icd10Code = Awaited<ReturnType<typeof fetchIcd10>>[number];

export const emrKeys = {
  me: ['emr', 'me'] as const,
  organizations: ['emr', 'organizations'] as const,
  catalog: (catalog: CatalogName, organizationId?: string) =>
    ['emr', 'catalog', catalog, organizationId ?? null] as const,
  catalogs: ['emr', 'catalog'] as const,
  icd10: (q: string) => ['emr', 'icd10', q] as const,
};

function fetchEmrMe() {
  return request(api.GET('/v1/me/emr'));
}

function fetchIcd10(q: string) {
  return request(api.GET('/v1/icd10', { params: { query: { ...(q ? { q } : {}), limit: 20 } } }));
}

export function emrMeQuery() {
  return queryOptions({ queryKey: emrKeys.me, queryFn: fetchEmrMe, staleTime: 60_000 });
}

export function organizationsQuery() {
  return queryOptions({
    queryKey: emrKeys.organizations,
    queryFn: () => request(api.GET('/v1/organizations')),
    staleTime: 60_000,
  });
}

/** One catalog, global entries plus the organization's own when `organizationId` is given. */
export function catalogQuery(catalog: CatalogName, organizationId?: string) {
  return queryOptions({
    queryKey: emrKeys.catalog(catalog, organizationId),
    queryFn: () =>
      request(
        api.GET('/v1/catalogs/{catalog}', {
          params: { path: { catalog }, query: organizationId ? { organizationId } : {} },
        }),
      ) as Promise<CatalogEntry[]>,
    staleTime: 5 * 60_000,
  });
}

export function icd10Query(q: string) {
  return queryOptions({
    queryKey: emrKeys.icd10(q),
    queryFn: () => fetchIcd10(q),
    staleTime: 5 * 60_000,
  });
}

/** The label of a coded value in `locale`, falling back to English and then to the code. */
export function labelOf(
  labels: Record<string, string> | null | undefined,
  locale: string,
  code = '',
): string {
  if (!labels) return code;
  return labels[locale] ?? labels[locale.split('-')[0] ?? ''] ?? labels.en ?? code;
}

/** Entries offered as choices for new input: active ones plus any retired code in `keep` (a record's current value). */
export function activeEntries(
  entries: readonly CatalogEntry[] | undefined,
  keep?: readonly (string | null | undefined)[],
): CatalogEntry[] {
  return (entries ?? []).filter((entry) => entry.active || (keep?.includes(entry.code) ?? false));
}

/** Map `code → label` of a catalog in `locale`. */
export function catalogLabels(
  entries: readonly CatalogEntry[] | undefined,
  locale: string,
): Map<string, string> {
  return new Map(
    (entries ?? []).map((entry) => [entry.code, labelOf(entry.labels, locale, entry.code)]),
  );
}
