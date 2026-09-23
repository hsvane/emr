/**
 * Shown on every page while a platform admin impersonates the tenant (spec §6.7): who is acting,
 * why, until when, and a way to end the support session early.
 */
import { ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { useAuth, useLogout } from '@/features/auth/session';
import { useFormatters } from '@/lib/format';

export function ImpersonationBanner() {
  const { t } = useTranslation();
  const { me } = useAuth();
  const logout = useLogout();
  const formatters = useFormatters();
  if (!me.impersonation) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
    >
      <ShieldAlert className="size-4 shrink-0" aria-hidden />
      <span className="font-medium">
        {t('impersonation.banner', { tenant: me.tenant.name, role: me.impersonation.roleKey })}
      </span>
      <span
        className="text-muted-foreground min-w-0 flex-1 truncate"
        title={me.impersonation.reason}
      >
        {t('impersonation.reason', { reason: me.impersonation.reason })}
      </span>
      <span title={formatters.dateTime(me.impersonation.expiresAt)}>
        {t('impersonation.expires', { when: formatters.ago(me.impersonation.expiresAt) })}
      </span>
      <Button
        size="sm"
        variant="outline"
        disabled={logout.isPending}
        onClick={() => logout.mutate()}
      >
        {t('impersonation.end')}
      </Button>
    </div>
  );
}
