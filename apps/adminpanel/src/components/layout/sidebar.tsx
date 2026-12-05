/**
 * Sidebar of the wireframe (design/source/Patients.dc.html): brand, organization selector,
 * Patients · Rounds · Reports · Admin, the Healing the Children and Rotary logos, the user with
 * their specialties, the EN/ES switch and the "Developed by Globalnexo" credit (product rules).
 */
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NavLink, useLocation } from 'react-router';

import type { Locale } from '@mjolnir/i18n';

import htcLogo from '@/assets/logo-healing-the-children-white.png';
import rotaryLogo from '@/assets/logo-rotary-white.png';
import { useNavItems, type NavItem } from '@/components/layout/nav-items';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/features/auth/session';
import { catalogLabels, catalogQuery } from '@/features/emr/api';
import { useOrg } from '@/features/emr/org-context';
import { changeLocale } from '@/i18n';
import { env } from '@/lib/env';
import { cn } from '@/lib/utils';

function isCurrent(item: NavItem, pathname: string): boolean {
  const prefixes = [item.to, ...(item.matches ?? [])];
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  const items = useNavItems();
  const { pathname } = useLocation();
  return (
    <nav aria-label={t('nav.menu')} className="flex flex-col gap-1 p-2">
      {items.map((item) => {
        const current = isCurrent(item, pathname);
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            aria-current={current ? 'page' : undefined}
            className={cn(
              'flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm transition-colors',
              'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
              current && 'bg-sidebar-accent text-sidebar-accent-foreground font-semibold',
            )}
          >
            <Icon className="size-[18px]" />
            {item.label}
          </NavLink>
        );
      })}
    </nav>
  );
}

/** The wireframe's "Organization" button: narrows the pages to one organization or all. */
export function OrgSelector() {
  const { t } = useTranslation();
  const { organizations, selected, select } = useOrg();
  if (organizations.length === 0) return null;
  const subtitle = selected
    ? t(`shell.org_kind.${selected.kind}`)
    : t('shell.org_count', { count: organizations.length });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="border-sidebar-ring bg-sidebar-accent/40 hover:bg-sidebar-accent/70 mx-2 mb-2 flex items-center gap-2 rounded-lg border px-3 py-2 text-left"
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-[11px] tracking-wide text-[#a9bcc6] uppercase">
              {t('shell.organization')}
            </span>
            <span className="truncate text-sm font-semibold text-white">
              {selected?.name ?? t('shell.all_organizations')}
            </span>
            <span className="truncate text-xs">{subtitle}</span>
          </span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-70" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuItem onSelect={() => select(null)}>
          <Check className={selected ? 'opacity-0' : 'opacity-100'} />
          {t('shell.all_organizations')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {organizations.map((org) => (
          <DropdownMenuItem key={org.id} onSelect={() => select(org.id)}>
            <Check className={selected?.id === org.id ? 'opacity-100' : 'opacity-0'} />
            <span className="flex flex-col">
              <span>{org.name}</span>
              <span className="text-muted-foreground text-xs">
                {t(`shell.org_kind.${org.kind}`)}
              </span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function LocaleToggle({ onChange }: { onChange?: (locale: Locale) => void }) {
  const { t, i18n } = useTranslation();
  return (
    <div
      role="group"
      aria-label={t('locale.label')}
      className="border-sidebar-ring flex shrink-0 overflow-hidden rounded-md border text-xs font-semibold"
    >
      {env.locales.supported.map((locale) => {
        const active = i18n.language === locale;
        return (
          <button
            key={locale}
            type="button"
            lang={locale}
            aria-pressed={active}
            onClick={() => void changeLocale(locale).then(() => onChange?.(locale))}
            className={cn(
              'px-2 py-1.5 uppercase',
              active ? 'bg-[#e6eef2] text-[#0f2a38]' : 'hover:text-white',
            )}
          >
            {locale}
          </button>
        );
      })}
    </div>
  );
}

function SidebarFooter({ onLocaleChange }: { onLocaleChange?: (locale: Locale) => void }) {
  const { t, i18n } = useTranslation();
  const { me, can } = useAuth();
  const { specialties } = useOrg();
  const specialtyCatalog = useQuery({
    ...catalogQuery('specialty'),
    enabled: can('patients.read'),
  });
  const labels = catalogLabels(specialtyCatalog.data, i18n.language);
  const specialtyText = specialties.map((code) => labels.get(code) ?? code).join(' · ');
  return (
    <div className="mt-auto flex flex-col gap-4 px-2 pt-6 pb-2">
      <div className="flex items-center gap-3 px-3">
        <img src={htcLogo} alt="Healing the Children" className="h-7 w-auto" />
        <span aria-hidden="true" className="h-5 w-px bg-white/25" />
        <img src={rotaryLogo} alt="Rotary International" className="h-[22px] w-auto" />
      </div>
      <div className="border-sidebar-border flex items-center justify-between gap-2 border-t px-3 pt-3">
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-semibold text-white">
            {me.user?.name || me.user?.email || t('impersonation.support_session')}
          </span>
          {specialtyText ? (
            <span className="truncate text-xs text-[#a9bcc6]">{specialtyText}</span>
          ) : null}
        </div>
        <LocaleToggle {...(onLocaleChange ? { onChange: onLocaleChange } : {})} />
      </div>
      <a
        href="https://www.globalnexo.com/"
        target="_blank"
        rel="noopener"
        className="px-3 text-xs text-[#a9bcc6] hover:text-white"
      >
        {t('shell.developed_by')} <span className="font-semibold">Globalnexo</span>
      </a>
    </div>
  );
}

export function SidebarContent({
  appName,
  onNavigate,
  onLocaleChange,
}: {
  appName: string;
  onNavigate?: () => void;
  onLocaleChange?: (locale: Locale) => void;
}) {
  return (
    <div className="bg-sidebar text-sidebar-foreground flex h-full flex-col py-4">
      <div className="flex items-center gap-2.5 px-4 pb-4">
        <span className="flex size-7 items-center justify-center rounded-lg border-2 border-white text-white">
          <Plus className="size-4" strokeWidth={2.6} />
        </span>
        <span className="truncate text-[17px] font-semibold text-white">{appName}</span>
      </div>
      <OrgSelector />
      <SidebarNav {...(onNavigate ? { onNavigate } : {})} />
      <SidebarFooter {...(onLocaleChange ? { onLocaleChange } : {})} />
    </div>
  );
}

export function Sidebar({
  appName,
  className,
  onLocaleChange,
}: {
  appName: string;
  className?: string;
  onLocaleChange?: (locale: Locale) => void;
}) {
  return (
    <aside className={cn('sticky top-0 h-svh w-60 shrink-0 flex-col overflow-y-auto', className)}>
      <SidebarContent appName={appName} {...(onLocaleChange ? { onLocaleChange } : {})} />
    </aside>
  );
}
