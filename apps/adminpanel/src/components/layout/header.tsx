import { useMutation } from '@tanstack/react-query';
import { Menu } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { authApi, authKeys } from '@/features/auth/api';
import { queryClient } from '@/lib/query-client';
import { clientErrors } from '@/lib/reporting';

import { CommandPalette } from './command-palette.js';
import { SidebarContent } from './sidebar.js';
import { UserMenu } from './user-menu.js';

/**
 * Logged in, the locale switch is the profile locale (spec §15.1): the choice follows the user
 * to every browser and decides the language of their emails.
 */
export function usePersistLocale(): (locale: string) => void {
  const persistLocale = useMutation({
    mutationFn: (locale: string) => authApi.updateProfile({ locale }),
    onSuccess: (me) => queryClient.setQueryData(authKeys.me, me),
    onError: (error) => clientErrors.report(error),
  });
  return persistLocale.mutate;
}

export function Header({
  appName,
  onLocaleChange,
}: {
  appName: string;
  onLocaleChange: (locale: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <header className="bg-background flex h-14 items-center gap-2 border-b px-4">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="md:hidden" aria-label={t('nav.open_menu')}>
            <Menu />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="bg-sidebar w-64 border-0 p-0">
          <SheetTitle className="sr-only">{appName}</SheetTitle>
          <SidebarContent
            appName={appName}
            onNavigate={() => setOpen(false)}
            onLocaleChange={onLocaleChange}
          />
        </SheetContent>
      </Sheet>
      <span className="font-semibold md:hidden">{appName}</span>
      <div className="flex-1" />
      <CommandPalette onLocaleChange={onLocaleChange} />
      <UserMenu />
    </header>
  );
}
