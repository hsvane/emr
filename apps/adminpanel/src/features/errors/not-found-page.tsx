import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';

import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  const { t } = useTranslation();
  const location = useLocation();
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
      <p className="text-muted-foreground font-mono text-sm">404</p>
      <h1 className="text-2xl font-semibold">{t('not_found.title')}</h1>
      <p className="text-muted-foreground">
        {t('not_found.description', { path: location.pathname })}
      </p>
      <Button asChild>
        <Link to="/">{t('actions.go_home')}</Link>
      </Button>
    </div>
  );
}
