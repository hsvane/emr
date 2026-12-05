/**
 * Entries of the panel navigation (spec §16.1, plan/14). The sidebar shows the clinical
 * sections (Patients · Rounds · Reports) and one Admin entry; the platform's administration
 * pages are listed on the Admin page (`useAdminItems`) and stay reachable from the palette.
 */
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  Building2,
  CalendarDays,
  FolderOpen,
  KeyRound,
  Languages,
  ListChecks,
  ListTree,
  Mail,
  MessageCircle,
  MessageSquare,
  Route,
  ScanLine,
  ScrollText,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Users,
  UsersRound,
  Wrench,
} from 'lucide-react';
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/features/auth/session';
import { env } from '@/lib/env';
import { publicConfigQuery } from '@/lib/queries';

export interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  /** Other path prefixes that mark this entry as current (Admin covers its sections). */
  matches?: string[];
  /** One-line explanation, shown on the Admin page. */
  description?: string;
}

/** Administration sections the caller may open, in the order of the Admin page. */
export function useAdminItems(): NavItem[] {
  const { t } = useTranslation();
  const { can, me } = useAuth();
  const { data: config } = useQuery(publicConfigQuery());
  const items: NavItem[] = [];
  const add = (permission: boolean, item: NavItem) => {
    if (permission) items.push(item);
  };
  add(can('organizations.manage') || can('patients.read'), {
    to: '/admin/organizations',
    label: t('nav.organizations'),
    icon: Building2,
    description: t('nav.organizations_hint'),
  });
  add(can('catalogs.manage'), {
    to: '/admin/catalogs',
    label: t('nav.catalogs'),
    icon: ListTree,
    description: t('nav.catalogs_hint'),
  });
  add(can('catalogs.manage'), {
    to: '/admin/protocols',
    label: t('nav.protocols'),
    icon: Route,
    description: t('nav.protocols_hint'),
  });
  add(can('whatsapp.manage'), {
    to: '/admin/whatsapp',
    label: t('nav.whatsapp_admin'),
    icon: MessageCircle,
    description: t('nav.whatsapp_admin_hint'),
  });
  add(can('users.read'), { to: '/users', label: t('nav.users'), icon: Users });
  add(can('roles.manage'), { to: '/roles', label: t('nav.roles'), icon: ShieldCheck });
  add(can('apikeys.manage'), { to: '/api-keys', label: t('nav.api_keys'), icon: KeyRound });
  add(can('files.read'), { to: '/files', label: t('nav.files'), icon: FolderOpen });
  add(can('email.manage'), { to: '/email', label: t('nav.email'), icon: Mail });
  add(can('jobs.read'), { to: '/jobs', label: t('nav.jobs'), icon: ListChecks });
  add(can('audit.read'), { to: '/audit', label: t('nav.audit'), icon: ScrollText });
  add(can('settings.read'), { to: '/settings', label: t('nav.settings'), icon: Settings });
  // AI only when the platform switch is on (§11.7); the tenant switch lives in its own Settings
  // tab, so the section stays reachable for whoever may turn it back on.
  add(Boolean(config?.ai.enabled) && can('ai.use'), {
    to: '/ai',
    label: t('nav.ai'),
    icon: Sparkles,
  });
  add(Boolean(config?.meta.enabled) && can('channels.manage'), {
    to: '/channels',
    label: t('nav.channels'),
    icon: MessageSquare,
  });
  // The platform scope only exists in multi mode and only the system tenant may use it (§6.5).
  if (env.tenancy.mode === 'multi' && me.tenant.isSystem) {
    add(can('platform.tenants.read'), {
      to: '/platform/tenants',
      label: t('nav.platform_tenants'),
      icon: Building2,
    });
    add(can('platform.jobs.manage'), {
      to: '/platform/jobs',
      label: t('nav.platform_jobs'),
      icon: Server,
    });
  }
  return items;
}

/** Sidebar entries. */
export function useNavItems(): NavItem[] {
  const { t } = useTranslation();
  const { can, me } = useAuth();
  const { data: config } = useQuery(publicConfigQuery());
  const adminItems = useAdminItems();
  const items: NavItem[] = [];
  if (can('patients.read')) {
    items.push({ to: '/patients', label: t('nav.patients'), icon: UsersRound });
  }
  if (can('screening.run')) {
    items.push({ to: '/screening', label: t('nav.screening'), icon: ScanLine });
  }
  if (can('rounds.read')) {
    items.push({ to: '/rounds', label: t('nav.rounds'), icon: CalendarDays });
  }
  if (can('reports.read')) {
    items.push({ to: '/reports', label: t('nav.reports'), icon: BarChart3 });
  }
  if (can('whatsapp.send')) {
    items.push({ to: '/whatsapp', label: t('nav.whatsapp'), icon: MessageCircle });
  }
  if (config?.meta.enabled && can('inbox.read')) {
    items.push({ to: '/inbox', label: t('nav.inbox'), icon: Mail });
  }
  // The review queue only while the tenant translates content (§15.4: `off` hides every control).
  if (me.features.translation.enabled && can('translations.review')) {
    items.push({ to: '/translations', label: t('nav.translations'), icon: Languages });
  }
  if (adminItems.length > 0) {
    items.push({
      to: '/admin',
      label: t('nav.admin'),
      icon: Wrench,
      matches: adminItems.map((item) => item.to),
    });
  }
  return items;
}
