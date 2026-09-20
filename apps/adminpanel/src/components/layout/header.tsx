import { Menu } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';

import { LocaleSwitcher } from './locale-switcher.js';
import { SidebarNav } from './sidebar.js';
import { UserMenu } from './user-menu.js';

export function Header({ appName }: { appName: string }) {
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
        <SheetContent side="left" className="w-64 p-0">
          <SheetHeader className="border-b">
            <SheetTitle>{appName}</SheetTitle>
          </SheetHeader>
          <SidebarNav onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
      <span className="font-semibold md:hidden">{appName}</span>
      <div className="flex-1" />
      <UserMenu />
      <LocaleSwitcher />
    </header>
  );
}
