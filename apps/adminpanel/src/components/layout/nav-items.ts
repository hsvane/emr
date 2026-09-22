/** Entries of the panel navigation; features add theirs here (spec §16.1). */
import { useQuery } from '@tanstack/react-query';
import {
  Building2,
  CalendarDays,
  FolderOpen,
  Home,
  KeyRound,
  Languages,
  ListChecks,
  Mail,
  MessageSquare,
  ScrollText,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Users,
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
}

export function useNavItems(): NavItem[] {
  const { t } = useTranslation();
  const { can, me } = useAuth();
  const { data: config } = useQuery(publicConfigQuery());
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
  // AI only when the platform switch is on (§11.7); the tenant switch lives in its own Settings
  // tab, so the section stays reachable for whoever may turn it back on.
  if (config?.ai.enabled && can('ai.use')) {
    items.push({ to: '/ai', label: t('nav.ai'), icon: Sparkles });
  }
  // Meta integrations (channels, inbox and posts) only when meta feature is enabled.
  if (config?.meta.enabled) {
    if (can('channels.manage')) {
      items.push({
        to: '/channels',
        label: t('nav.channels', { defaultValue: 'Channels' }),
        icon: MessageSquare,
      });
    }
    if (can('inbox.read')) {
      items.push({ to: '/inbox', label: t('nav.inbox', { defaultValue: 'Inbox' }), icon: Mail });
    }
    if (can('posts.read')) {
      items.push({ to: '/posts', label: t('nav.posts'), icon: CalendarDays });
    }
  }
  // The review queue only while the tenant translates content (§15.4: `off` hides every control).
  if (me.features.translation.enabled && can('translations.review')) {
    items.push({ to: '/translations', label: t('nav.translations'), icon: Languages });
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
