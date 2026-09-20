/** Entries of the panel navigation; features add theirs here (spec §16.1). */
import { Home, KeyRound, ShieldCheck, Users } from 'lucide-react';
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/features/auth/session';

export interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

export function useNavItems(): NavItem[] {
  const { t } = useTranslation();
  const { can } = useAuth();
  const items: NavItem[] = [{ to: '/', label: t('nav.home'), icon: Home }];
  if (can('users.read')) items.push({ to: '/users', label: t('nav.users'), icon: Users });
  if (can('roles.manage')) items.push({ to: '/roles', label: t('nav.roles'), icon: ShieldCheck });
  if (can('apikeys.manage')) {
    items.push({ to: '/api-keys', label: t('nav.api_keys'), icon: KeyRound });
  }
  return items;
}
