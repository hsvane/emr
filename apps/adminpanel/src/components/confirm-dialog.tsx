/**
 * Confirmation dialog for destructive actions (spec §16.2). Replaces `window.confirm` so the
 * prompt is styled, localized and keyboard-accessible; `useConfirm` returns a promise-based
 * `confirm()` so call sites read like the old one-liner.
 */
import { type ReactNode, useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface ConfirmOptions {
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: ReactNode;
  cancelLabel?: ReactNode;
  destructive?: boolean;
}

export function ConfirmDialog({
  open,
  options,
  onResolve,
}: {
  open: boolean;
  options: ConfirmOptions;
  onResolve: (confirmed: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onResolve(false)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{options.title}</DialogTitle>
          {options.description ? (
            <DialogDescription>{options.description}</DialogDescription>
          ) : null}
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onResolve(false)}>
            {options.cancelLabel ?? t('actions.cancel')}
          </Button>
          <Button
            type="button"
            variant={options.destructive === false ? 'default' : 'destructive'}
            autoFocus
            onClick={() => onResolve(true)}
          >
            {options.confirmLabel ?? t('actions.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** `const { confirm, dialog } = useConfirm(); … if (await confirm({ title })) …; render {dialog}. */
export function useConfirm() {
  const [state, setState] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((confirmed: boolean) => void) | null>(null);
  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        resolver.current?.(false);
        resolver.current = resolve;
        setState(options);
      }),
    [],
  );
  const onResolve = useCallback((confirmed: boolean) => {
    resolver.current?.(confirmed);
    resolver.current = null;
    setState(null);
  }, []);
  const dialog = state ? (
    <ConfirmDialog open options={state} onResolve={onResolve} />
  ) : null;
  return { confirm, dialog };
}
