/** Shown in multi-tenant mode when the URL names no tenant (spec §16.1, §6.3). */
import { useTranslation } from 'react-i18next';

export function TenantNotFoundPage() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
      <p className="text-muted-foreground font-mono text-sm">404</p>
      <h1 className="text-2xl font-semibold">{t('errors:tenant_not_found')}</h1>
      <p className="text-muted-foreground">{t('tenant_not_found.description')}</p>
    </div>
  );
}
