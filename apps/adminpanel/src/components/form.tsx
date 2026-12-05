/**
 * Small form helpers shared by every panel form (spec §16.2): a labelled field with its error,
 * an alert that renders any error thrown by `request`, and a submit button with a busy state.
 */
import { AlertCircle, Loader2 } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { errorKey, problemOf } from '@/lib/request';
import { cn } from '@/lib/utils';

export function Field({
  label,
  error,
  hint,
  className,
  children,
}: {
  label: ReactNode;
  error?: string | undefined;
  hint?: ReactNode | undefined;
  className?: string;
  children: (props: {
    id: string;
    'aria-invalid': boolean;
    'aria-describedby': string | undefined;
  }) => ReactNode;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ');
  return (
    <div className={cn('grid gap-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
      {children({
        id,
        'aria-invalid': Boolean(error),
        'aria-describedby': describedBy || undefined,
      })}
      {hint ? (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Renders an error thrown by `request` (or nothing). Field errors are shown next to the fields. */
/**
 * Moves the user to a new error: the first invalid field of the surrounding form (scrolled to the
 * middle and focused), or this alert when no field is marked. Runs after paint, so field errors
 * set in the same mutation callback are already rendered.
 */
function useRevealError(error: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!error) return;
    const frame = requestAnimationFrame(() => {
      const alert = ref.current;
      if (!alert) return;
      const scope = alert.closest('form, [role="dialog"]') ?? document;
      const field = scope.querySelector<HTMLElement>('[aria-invalid="true"]');
      const target = field ?? alert;
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (field) field.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [error]);
  return ref;
}

export function ErrorAlert({ error, className }: { error: unknown; className?: string }) {
  const { t } = useTranslation();
  const ref = useRevealError(error);
  if (!error) return null;
  const problem = problemOf(error);
  const message = t(errorKey(error), { defaultValue: problem?.title ?? t('errors:unknown') });
  return (
    <Alert ref={ref} variant="destructive" className={className}>
      <AlertCircle />
      <AlertTitle>{message}</AlertTitle>
      {problem?.detail && problem.detail !== problem.title ? (
        <AlertDescription>{problem.detail}</AlertDescription>
      ) : null}
    </Alert>
  );
}

export function SubmitButton({
  busy,
  children,
  className,
  ...props
}: React.ComponentProps<typeof Button> & { busy?: boolean }) {
  return (
    <Button type="submit" disabled={busy || props.disabled} className={className} {...props}>
      {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
      {children}
    </Button>
  );
}

/** Page heading used by every panel page. */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </div>
  );
}
