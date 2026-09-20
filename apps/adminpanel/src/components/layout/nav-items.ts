/** Entries of the panel navigation; features add theirs here (spec §16.1). */
import { Home } from 'lucide-react';
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';

export interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

export function useNavItems(): NavItem[] {
  const { t } = useTranslation();
  return [{ to: '/', label: t('nav.home'), icon: Home }];
}
