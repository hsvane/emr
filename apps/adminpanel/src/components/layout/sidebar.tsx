import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';

import { useNavItems } from '@/components/layout/nav-items';
import { cn } from '@/lib/utils';

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  const items = useNavItems();
  return (
    <nav aria-label={t('nav.menu')} className="flex flex-col gap-1 p-2">
      {items.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
              'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
              isActive && 'bg-sidebar-accent text-sidebar-accent-foreground',
            )
          }
        >
          <Icon className="size-4" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

export function Sidebar({ appName, className }: { appName: string; className?: string }) {
  return (
    <aside className={cn('bg-sidebar text-sidebar-foreground w-60 flex-col border-r', className)}>
      <div className="flex h-14 items-center border-b px-4 text-lg font-semibold">{appName}</div>
      <SidebarNav />
    </aside>
  );
}
