/**
 * Admin (plan/14): one page listing every administration section the caller may open — the
 * EMR's organizations, catalogs, protocols and WhatsApp numbers next to the platform's users,
 * roles, settings, jobs and audit pages.
 */
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { PageHeader } from '@/components/form';
import { useAdminItems } from '@/components/layout/nav-items';

export function AdminPage() {
  const { t } = useTranslation();
  const items = useAdminItems();
  return (
    <div className="space-y-6">
      <PageHeader title={t('admin_page.title')} description={t('admin_page.description')} />
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {items.map(({ to, label, icon: Icon, description }) => (
          <li key={to}>
            <Link
              to={to}
              className="bg-card hover:border-primary flex min-h-11 items-start gap-3 rounded-xl border p-4 transition-colors"
            >
              <Icon className="text-primary mt-0.5 size-5 shrink-0" />
              <span className="flex flex-col gap-1">
                <span className="font-semibold">{label}</span>
                {description ? (
                  <span className="text-muted-foreground text-sm">{description}</span>
                ) : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
