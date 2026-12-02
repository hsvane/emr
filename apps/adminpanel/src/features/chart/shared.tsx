/** Small pieces shared by the chart tabs: catalog labels, section frame, form dialog. */
import { useQuery } from '@tanstack/react-query';
import type { FormEvent, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { CatalogName } from '@mjolnir/schemas';

import { ErrorAlert, SubmitButton } from '@/components/form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { activeEntries, catalogLabels, catalogQuery, type CatalogEntry } from '@/features/emr/api';

/** Entries of a catalog and a `label(code)` in the UI language (the code itself as a fallback). */
export function useCatalog(catalog: CatalogName, organizationId?: string) {
  const { i18n } = useTranslation();
  const query = useQuery(catalogQuery(catalog, organizationId));
  const entries: CatalogEntry[] = activeEntries(query.data);
  const labels = catalogLabels(query.data, i18n.language);
  return { entries, label: (code: string) => labels.get(code) ?? code, labels };
}

/** Age text of the side card; `t` is any i18next translate function of the chart namespace. */
export function ageText(
  t: (key: 'age_years_months' | 'age_months', options: Record<string, number>) => string,
  years: number,
  totalMonths: number,
): string {
  return years >= 1
    ? t('age_years_months', { years, months: totalMonths - years * 12 })
    : t('age_months', { months: totalMonths });
}

export function Panel({
  title,
  actions,
  children,
  id,
}: {
  title: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  id: string;
}) {
  return (
    <section aria-labelledby={id} className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="text-base font-semibold">
          {title}
        </h2>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  onSubmit,
  busy,
  error,
  submitLabel,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  onSubmit: () => void;
  busy: boolean;
  error: unknown;
  submitLabel?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation('chart');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          {children}
          <ErrorAlert error={error} />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => onOpenChange(false)}
            >
              {t('cancel')}
            </Button>
            <SubmitButton busy={busy} className="min-h-11">
              {submitLabel ?? t('save')}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export const controlClass = 'min-h-11 md:min-h-9';
