/**
 * The organization selector of the sidebar (plan/14, wireframe "Organization" button). It only
 * narrows what the pages ask for (`organizationId` filters, the organization of a new record);
 * the API enforces the scope on its own, so the selection is a convenience, never a guard.
 * `null` means every organization in the caller's scope.
 */
import { useQuery } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

import { useAuth } from '@/features/auth/session';

import { emrMeQuery, type EmrMe } from './api.js';

const STORAGE_KEY = 'emr.organization';

export type ScopedOrganization = EmrMe['organizations'][number];

interface OrgContextValue {
  /** Organizations in the caller's scope (empty while loading or without `patients.read`). */
  organizations: ScopedOrganization[];
  /** The selected organization, or `null` for all of them. */
  selected: ScopedOrganization | null;
  select: (organizationId: string | null) => void;
  /** Organization for a new record: the selection, else the only local org in scope. */
  defaultOrganizationId: string | null;
  specialties: string[];
  orgsAll: boolean;
  loading: boolean;
}

const OrgContext = createContext<OrgContextValue | null>(null);

function readSaved(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function save(value: string | null): void {
  try {
    if (value) localStorage.setItem(STORAGE_KEY, value);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage may be unavailable; the selection then lasts for the page's lifetime only.
  }
}

export function OrgProvider({ children }: { children: ReactNode }) {
  const { can } = useAuth();
  const me = useQuery({ ...emrMeQuery(), enabled: can('patients.read') });
  const [selectedId, setSelectedId] = useState<string | null>(readSaved);

  const select = useCallback((organizationId: string | null) => {
    setSelectedId(organizationId);
    save(organizationId);
  }, []);

  const value = useMemo<OrgContextValue>(() => {
    const organizations = me.data?.organizations ?? [];
    // A saved id that left the scope (membership removed) silently falls back to "all".
    const selected = organizations.find((org) => org.id === selectedId) ?? null;
    const locals = organizations.filter((org) => org.kind === 'local');
    const defaultOrganizationId =
      selected?.kind === 'local'
        ? selected.id
        : locals.length === 1
          ? (locals[0]?.id ?? null)
          : null;
    return {
      organizations,
      selected,
      select,
      defaultOrganizationId,
      specialties: me.data?.specialties ?? [],
      orgsAll: me.data?.orgsAll ?? false,
      loading: me.isPending && me.fetchStatus !== 'idle',
    };
  }, [me.data, me.isPending, me.fetchStatus, selectedId, select]);

  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}

export function useOrg(): OrgContextValue {
  const value = useContext(OrgContext);
  if (!value) throw new Error('useOrg outside <OrgProvider>');
  return value;
}

/** The `organizationId` query filter of list pages: the selection, or nothing for "all". */
export function useOrgFilter(): { organizationId?: string } {
  const { selected } = useOrg();
  return selected ? { organizationId: selected.id } : {};
}
