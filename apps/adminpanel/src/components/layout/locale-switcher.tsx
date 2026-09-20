import { Check, Languages } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { changeLocale } from '@/i18n';
import { env } from '@/lib/env';

export function LocaleSwitcher() {
  const { t, i18n } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t('locale.label')}>
          <Languages />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {env.locales.supported.map((locale) => (
          <DropdownMenuItem
            key={locale}
            lang={locale}
            onSelect={() => void changeLocale(locale)}
            aria-current={i18n.language === locale ? 'true' : undefined}
          >
            <Check className={i18n.language === locale ? 'opacity-100' : 'opacity-0'} />
            {t(`locale.${locale}`)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
