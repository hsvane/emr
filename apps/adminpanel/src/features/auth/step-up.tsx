/**
 * Step-up authentication (spec §9.3): sensitive actions may answer 403 `step_up_required`.
 * `useStepUp().run(fn)` executes `fn`, and when it fails with that code asks for the password
 * (or a second factor) in a dialog, re-authenticates and retries `fn` once.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { ErrorAlert, Field, SubmitButton } from '@/components/form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { isApiError } from '@/lib/request';

import { authApi, authKeys } from './api.js';

interface StepUpContextValue {
  run: <T>(fn: () => Promise<T>) => Promise<T>;
}

const StepUpContext = createContext<StepUpContextValue | null>(null);

interface Pending {
  resolve: () => void;
  reject: (error: unknown) => void;
}

export class StepUpCancelled extends Error {
  constructor() {
    super('step-up cancelled');
    this.name = 'StepUpCancelled';
  }
}

export function StepUpProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pending = useRef<Pending | null>(null);

  const askForStepUp = useCallback(
    () =>
      new Promise<void>((resolve, reject) => {
        pending.current = { resolve, reject };
        setOpen(true);
      }),
    [],
  );

  const run = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T> => {
      try {
        return await fn();
      } catch (error) {
        if (!isApiError(error, 'step_up_required')) throw error;
        await askForStepUp();
        return fn();
      }
    },
    [askForStepUp],
  );

  const settle = useCallback((ok: boolean) => {
    const current = pending.current;
    pending.current = null;
    setOpen(false);
    if (!current) return;
    if (ok) current.resolve();
    else current.reject(new StepUpCancelled());
  }, []);

  const value = useMemo(() => ({ run }), [run]);
  return (
    <StepUpContext.Provider value={value}>
      {children}
      <StepUpDialog open={open} onDone={() => settle(true)} onCancel={() => settle(false)} />
    </StepUpContext.Provider>
  );
}

export function useStepUp(): StepUpContextValue {
  const value = useContext(StepUpContext);
  if (!value) throw new Error('useStepUp used outside StepUpProvider');
  return value;
}

/** Re-authentication dialog. Password first; when the account has MFA the API asks for a code too. */
function StepUpDialog({
  open,
  onDone,
  onCancel,
}: {
  open: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation('auth');
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<'password' | 'code'>('password');
  const form = useForm<{ password: string; code: string }>({
    defaultValues: { password: '', code: '' },
  });

  const finish = async () => {
    await queryClient.invalidateQueries({ queryKey: authKeys.me });
    form.reset();
    setPhase('password');
    onDone();
  };

  const reauth = useMutation({
    mutationFn: (password: string) => authApi.reauth(password),
    onSuccess: async (result) => {
      if (result.state === 'pending_mfa') {
        setPhase('code');
        return;
      }
      await finish();
    },
  });

  const verify = useMutation({
    mutationFn: (code: string) =>
      authApi.verify(code.length >= 10 ? { recoveryCode: code } : { code }),
    onSuccess: finish,
  });

  const busy = reauth.isPending || verify.isPending;
  const cancel = () => {
    form.reset();
    setPhase('password');
    reauth.reset();
    verify.reset();
    onCancel();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : cancel())}>
      <DialogContent>
        <form
          onSubmit={form.handleSubmit((values) =>
            phase === 'password' ? reauth.mutate(values.password) : verify.mutate(values.code),
          )}
          className="space-y-4"
        >
          <DialogHeader>
            <DialogTitle>{t('step_up.title')}</DialogTitle>
            <DialogDescription>
              {phase === 'password' ? t('step_up.description') : t('step_up.code_description')}
            </DialogDescription>
          </DialogHeader>
          <ErrorAlert error={reauth.error ?? verify.error} />
          {phase === 'password' ? (
            <Field label={t('fields.password')} error={form.formState.errors.password?.message}>
              {(props) => (
                <Input
                  {...props}
                  type="password"
                  autoComplete="current-password"
                  autoFocus
                  {...form.register('password', { required: t('validation.required') })}
                />
              )}
            </Field>
          ) : (
            <Field label={t('fields.code')} error={form.formState.errors.code?.message}>
              {(props) => (
                <Input
                  {...props}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  {...form.register('code', {
                    required: t('validation.required'),
                    minLength: { value: 6, message: t('validation.code_length') },
                  })}
                />
              )}
            </Field>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={cancel} disabled={busy}>
              {t('common:actions.cancel')}
            </Button>
            <SubmitButton busy={busy}>{t('step_up.confirm')}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
