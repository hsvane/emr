import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorAlert } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { CatalogEntry } from '@/features/emr/api';
import { labelOf } from '@/features/emr/api';

/** Pick the procedures of a case from the `procedure` catalog (minutes are the round's standards). */
export function ProcedureDialog({
  title,
  description,
  entries,
  durations,
  initial,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  title: string;
  description?: string;
  entries: readonly CatalogEntry[];
  durations: Record<string, number>;
  initial: string[];
  busy: boolean;
  error: unknown;
  onSubmit: (codes: string[]) => void;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation('surgery');
  const [selected, setSelected] = useState<string[]>(initial);
  const toggle = (code: string, on: boolean) =>
    setSelected((current) => (on ? [...current, code] : current.filter((c) => c !== code)));
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <ErrorAlert error={error} />
        <fieldset className="grid max-h-80 gap-1 overflow-y-auto">
          <legend className="sr-only">{t('procedures')}</legend>
          {entries.map((entry) => (
            <label
              key={entry.code}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-muted"
            >
              <Checkbox
                checked={selected.includes(entry.code)}
                onCheckedChange={(value) => toggle(entry.code, value === true)}
              />
              <span className="flex-1 text-sm">
                {labelOf(entry.labels, i18n.language, entry.code)}
              </span>
              {durations[entry.code] !== undefined ? (
                <span className="font-mono text-xs text-muted-foreground">
                  {t('minutes', { count: durations[entry.code] })}
                </span>
              ) : null}
            </label>
          ))}
        </fieldset>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button disabled={busy || selected.length === 0} onClick={() => onSubmit(selected)}>
            {t('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
