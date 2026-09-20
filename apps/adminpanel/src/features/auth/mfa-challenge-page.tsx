/** Second step of the login (spec §9.3): pick a method, get a code, verify or use a recovery code. */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router';

import { ErrorAlert, Field, SubmitButton } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';

import { authApi, authKeys } from './api.js';
import { AuthCard } from './auth-layout.js';
import { useLogout, useMe } from './session.js';

export function MfaChallengePage() {
  const { t } = useTranslation('auth');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const logout = useLogout();
  const methods = me?.mfa.methods ?? [];
  const primary = methods.find((m) => m.isPrimary) ?? methods[0];
  const [methodId, setMethodId] = useState(primary?.id ?? '');
  const [recovery, setRecovery] = useState(false);
  const method = methods.find((m) => m.id === methodId) ?? primary;
  const form = useForm<{ code: string }>({ defaultValues: { code: '' } });

  const challenge = useMutation({ mutationFn: (id: string) => authApi.challenge(id) });
  const verify = useMutation({
    mutationFn: (code: string) =>
      recovery ? authApi.verify({ recoveryCode: code }) : authApi.verify({ methodId, code }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: authKeys.me });
      navigate('/', { replace: true });
    },
  });

  if (me && me.session.state !== 'pending_mfa') return <Navigate to="/" replace />;

  const needsChallenge = !recovery && method !== undefined && method.type !== 'totp';
  const sent = challenge.isSuccess && challenge.variables === methodId;

  return (
    <AuthCard
      title={t('mfa.title')}
      description={recovery ? t('mfa.recovery_description') : t('mfa.description')}
      footer={
        <div className="flex flex-wrap gap-4">
          {me?.mfa.hasRecoveryCodes ? (
            <button type="button" className="underline" onClick={() => setRecovery((v) => !v)}>
              {recovery ? t('mfa.use_method') : t('mfa.use_recovery')}
            </button>
          ) : null}
          <button type="button" className="underline" onClick={() => logout.mutate()}>
            {t('mfa.cancel')}
          </button>
        </div>
      }
    >
      <form onSubmit={form.handleSubmit((v) => verify.mutate(v.code))} className="space-y-4">
        <ErrorAlert error={verify.error ?? challenge.error} />
        {!recovery && methods.length > 1 ? (
          <Field label={t('mfa.method')}>
            {(props) => (
              <Select
                {...props}
                value={methodId}
                onChange={(e) => {
                  setMethodId(e.target.value);
                  challenge.reset();
                }}
              >
                {methods.map((m) => (
                  <option key={m.id} value={m.id}>
                    {t(`mfa.types.${m.type}`)}
                    {m.destination ? ` · ${m.destination}` : ''}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : null}
        {needsChallenge ? (
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={challenge.isPending}
              onClick={() => challenge.mutate(methodId)}
            >
              {sent ? t('mfa.resend') : t('mfa.send_code')}
            </Button>
            {sent ? (
              <span className="text-sm text-muted-foreground">
                {t('mfa.sent_to', { destination: method?.destination ?? '' })}
              </span>
            ) : null}
          </div>
        ) : null}
        {!recovery && method?.type === 'totp' ? (
          <Alert>
            <AlertDescription>{t('mfa.totp_hint')}</AlertDescription>
          </Alert>
        ) : null}
        <Field
          label={recovery ? t('fields.recovery_code') : t('fields.code')}
          error={form.formState.errors.code?.message}
        >
          {(props) => (
            <Input
              {...props}
              inputMode={recovery ? 'text' : 'numeric'}
              autoComplete="one-time-code"
              autoFocus
              {...form.register('code', {
                required: t('validation.required'),
                minLength: { value: 6, message: t('validation.code_length') },
              })}
            />
          )}
        </Field>
        <SubmitButton busy={verify.isPending} className="w-full">
          {t('mfa.submit')}
        </SubmitButton>
      </form>
    </AuthCard>
  );
}
