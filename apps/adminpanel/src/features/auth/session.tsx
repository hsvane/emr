/**
 * Session state of the panel (spec §16.2): `GET /auth/me` is the single source of the current
 * user, tenant and permissions. Route guards redirect to the login, MFA challenge or forced
 * enrolment screens; permission guards hide pages the user cannot use (the API still enforces).
 */
import { useMutation, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useNavigate } from 'react-router';

import { isLocale } from '@mjolnir/i18n';

import { Skeleton } from '@/components/ui/skeleton';
import { changeLocale, i18n } from '@/i18n';
import { api } from '@/lib/api';
import { env } from '@/lib/env';
import { setDisplayFormats, setTimezone } from '@/lib/format';
import { queryClient } from '@/lib/query-client';
import { errorKey, isApiError } from '@/lib/request';

import { authApi, authKeys, meQuery, type Me } from './api.js';

export const LOGIN_PATH = '/login';
export const MFA_PATH = '/mfa';
export const MFA_ENROL_PATH = '/mfa/enrol';

/** Pages a session that has not finished MFA may still use (mirrors the API's allow list). */
const MFA_PAGES = [MFA_PATH, MFA_ENROL_PATH];

// A 401 anywhere means the session ended (idle timeout, revoked, password changed): refetch the
// principal so the guards send the user back to the login page. `/auth/me` itself is excluded
// or the refetch would loop.
const NOT_SESSION_LOSS = ['/auth/login', '/auth/me'];
api.use({
  onResponse({ response, request }) {
    const path = new URL(request.url).pathname;
    if (response.status === 401 && !NOT_SESSION_LOSS.some((suffix) => path.endsWith(suffix))) {
      void queryClient.invalidateQueries({ queryKey: authKeys.me });
    }
    return response;
  },
});

export function useMe() {
  return useQuery(meQuery());
}

/**
 * Applies the profile preferences to the panel (spec §15.1): a saved user locale outranks the
 * switcher's choice, and dates render in the user's timezone. Logging out restores the browser.
 */
export function useProfilePreferences(me: Me | undefined): void {
  const locale = me?.user?.locale;
  const timezone = me?.user?.timezone;
  const dateFormat = me?.display.dateFormat;
  const timeFormat = me?.display.timeFormat;
  useEffect(() => {
    setTimezone(timezone);
  }, [timezone]);
  useEffect(() => {
    setDisplayFormats(dateFormat && timeFormat ? { dateFormat, timeFormat } : undefined);
  }, [dateFormat, timeFormat]);
  useEffect(() => {
    if (!locale || !isLocale(locale) || !env.locales.supported.includes(locale)) return;
    if (i18n.language !== locale) void changeLocale(locale);
  }, [locale]);
}

/** Ends the session and drops every cached query, which may hold data of the tenant. */
export function useLogout() {
  const navigate = useNavigate();
  return useMutation({
    mutationFn: () => authApi.logout(),
    onSettled: () => {
      queryClient.clear();
      setTimezone(undefined);
      setDisplayFormats(undefined);
      navigate(LOGIN_PATH, { replace: true });
    },
  });
}

/** The current principal; only valid under `RequireAuth`, where `me` is guaranteed to exist. */
export function useAuth(): { me: Me; can: (permission: string) => boolean; isAdmin: boolean } {
  const { data } = useMe();
  if (!data) throw new Error('useAuth used outside an authenticated route');
  const permissions = data.permissions;
  const can = useCallback((permission: string) => permissions.includes(permission), [permissions]);
  return { me: data, can, isAdmin: data.roles.includes('owner') || data.roles.includes('admin') };
}

function CenteredSkeleton() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-svh items-center justify-center" aria-busy="true">
      <span className="sr-only">{t('state.loading')}</span>
      <Skeleton className="h-24 w-72" />
    </div>
  );
}

/** Where the guards should send an unauthenticated visitor; the target is restored after login. */
function loginRedirect(pathname: string, search: string): string {
  const from = `${pathname}${search}`;
  return from === '/' ? LOGIN_PATH : `${LOGIN_PATH}?from=${encodeURIComponent(from)}`;
}

/**
 * Renders `children` only for a fully authenticated session: logged in, MFA verified when the
 * session is pending, enrolled when the policy forces it.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const me = useMe();
  const location = useLocation();
  const { t } = useTranslation();
  useProfilePreferences(me.data);

  if (me.isPending) return <CenteredSkeleton />;
  if (me.isError) {
    if (isApiError(me.error, 'unauthorized') || isApiError(me.error, 'tenant_mismatch')) {
      return <Navigate to={loginRedirect(location.pathname, location.search)} replace />;
    }
    return (
      <div role="alert" className="p-6 text-destructive">
        {t(errorKey(me.error), { defaultValue: t('errors:unknown') })}
      </div>
    );
  }
  const data = me.data;
  const onMfaPage = MFA_PAGES.includes(location.pathname);
  if (data.session.state === 'pending_mfa' && !onMfaPage) {
    return <Navigate to={MFA_PATH} replace />;
  }
  if (data.session.state === 'active' && data.mfa.enrollmentRequired && !onMfaPage) {
    return <Navigate to={MFA_ENROL_PATH} replace />;
  }
  return <>{children}</>;
}

/** Guard for the MFA pages: a session must exist, but it may still be `pending_mfa`. */
export function RequireSession({ children }: { children: ReactNode }) {
  const me = useMe();
  const location = useLocation();
  if (me.isPending) return <CenteredSkeleton />;
  if (me.isError) {
    return <Navigate to={loginRedirect(location.pathname, location.search)} replace />;
  }
  return <>{children}</>;
}

/** Sends an already authenticated visitor away from the public auth pages. */
export function RedirectIfAuthenticated({ children }: { children: ReactNode }) {
  const me = useMe();
  if (me.isPending) return <CenteredSkeleton />;
  if (me.data) {
    if (me.data.session.state === 'pending_mfa') return <Navigate to={MFA_PATH} replace />;
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

export function RequirePermission({
  permission,
  children,
}: {
  permission: string;
  children: ReactNode;
}) {
  const { can } = useAuth();
  const { t } = useTranslation();
  if (!can(permission)) {
    return (
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t('forbidden.title')}</h1>
        <p className="text-muted-foreground">{t('forbidden.description')}</p>
      </div>
    );
  }
  return <>{children}</>;
}
