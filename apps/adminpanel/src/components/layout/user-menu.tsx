/** Header menu of the signed-in user: profile link and logout (spec §16.2). */
import { LogOut, UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { UserAvatar } from '@/components/user-avatar';
import { useAuth, useLogout } from '@/features/auth/session';

function displayName(user: { name: string; email: string } | null, fallback: string): string {
  return user ? user.name || user.email : fallback;
}

export function UserMenu() {
  const { t } = useTranslation();
  const { me } = useAuth();
  const logout = useLogout();
  // A support session (spec §6.7) has no tenant user: the menu names the platform role instead.
  const label = displayName(me.user, t('impersonation.support_session'));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={t('nav.user_menu')}>
          {me.user ? <UserAvatar user={me.user} size="sm" /> : <UserRound />}
          <span className="hidden max-w-40 truncate sm:inline">{label}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="grid gap-0.5">
          <span className="truncate">{me.user?.name ?? label}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">
            {me.user?.email ?? me.impersonation?.roleKey}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {me.user ? (
          <DropdownMenuItem asChild>
            <Link to="/profile">
              <UserRound />
              {t('nav.profile')}
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem disabled={logout.isPending} onSelect={() => logout.mutate()}>
          <LogOut />
          {t('nav.logout')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
