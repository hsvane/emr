/** Entries of the panel navigation; features add theirs here (spec §16.1). */
import {
  Building2,
  FolderOpen,
  Home,
  KeyRound,
  ListChecks,
  Mail,
  ScrollText,
  Server,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/features/auth/session';
import { env } from '@/lib/env';

export interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

export function useNavItems(): NavItem[] {
  const { t } = useTranslation();
  const { can, me } = useAuth();
  const items: NavItem[] = [{ to: '/', label: t('nav.home'), icon: Home }];
  if (can('users.read')) items.push({ to: '/users', label: t('nav.users'), icon: Users });
  if (can('roles.manage')) items.push({ to: '/roles', label: t('nav.roles'), icon: ShieldCheck });
  if (can('apikeys.manage')) {
    items.push({ to: '/api-keys', label: t('nav.api_keys'), icon: KeyRound });
  }
  if (can('files.read')) items.push({ to: '/files', label: t('nav.files'), icon: FolderOpen });
  if (can('email.manage')) items.push({ to: '/email', label: t('nav.email'), icon: Mail });
  if (can('jobs.read')) items.push({ to: '/jobs', label: t('nav.jobs'), icon: ListChecks });
  if (can('audit.read')) items.push({ to: '/audit', label: t('nav.audit'), icon: ScrollText });
  if (can('settings.read')) {
    items.push({ to: '/settings', label: t('nav.settings'), icon: Settings });
  }
  // The platform scope only exists in multi mode and only the system tenant may use it (§6.5).
  if (env.tenancy.mode === 'multi' && me.tenant.isSystem) {
    if (can('platform.tenants.read')) {
      items.push({ to: '/platform/tenants', label: t('nav.platform_tenants'), icon: Building2 });
    }
    if (can('platform.jobs.manage')) {
      items.push({ to: '/platform/jobs', label: t('nav.platform_jobs'), icon: Server });
    }
  }
  return items;
}
