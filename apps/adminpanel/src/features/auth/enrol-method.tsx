/**
 * Enrolment of a second factor (spec §9.3), shared by the forced enrolment page and the profile:
 * choose a method, prove possession with a code, and keep the recovery codes when they are issued.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { ErrorAlert, Field, SubmitButton } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';

import { authApi, authKeys, type MfaMethodType } from './api.js';
import { RecoveryCodes } from './recovery-codes.js';
import { useMe } from './session.js';
import { useStepUp } from './step-up.js';

type Enrolment = Awaited<ReturnType<typeof authApi.enrol>>;

export function EnrolMethodForm({
  onDone,
  onCancel,
}: {
  onDone: () => void;
  onCancel?: () => void;
}) {
  const { t } = useTranslation('auth');
  const queryClient = useQueryClient();
  const { run } = useStepUp();
  const { data: me } = useMe();
  const available = me?.features.mfaMethods ?? ['totp', 'email'];
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const choose = useForm<{ type: MfaMethodType; destination: string }>({
    defaultValues: { type: available[0] ?? 'totp', destination: '' },
  });
  const type = choose.watch('type');
  const codeForm = useForm<{ code: string }>({ defaultValues: { code: '' } });

  const start = useMutation({
    mutationFn: (values: { type: MfaMethodType; destination: string }) =>
      run(() =>
        authApi.enrol(
          values.type === 'whatsapp'
            ? { type: values.type, destination: values.destination }
            : { type: values.type },
        ),
      ),
    onSuccess: setEnrolment,
  });

  const finish = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: authKeys.me }),
      queryClient.invalidateQueries({ queryKey: authKeys.mfaMethods }),
    ]);
  };

  const verify = useMutation({
    mutationFn: (code: string) => {
      if (!enrolment) throw new Error('no enrolment in progress');
      return authApi.verify({ methodId: enrolment.method.id, code });
    },
    onSuccess: async (result) => {
      await finish();
      if (result.recoveryCodes && result.recoveryCodes.length > 0) {
        setRecoveryCodes(result.recoveryCodes);
      } else {
        onDone();
      }
    },
  });

  if (recoveryCodes) {
    return (
      <div className="space-y-4">
        <RecoveryCodes codes={recoveryCodes} />
        <Button type="button" className="w-full" onClick={onDone}>
          {t('recovery.saved')}
        </Button>
      </div>
    );
  }

  if (enrolment) {
    return (
      <form onSubmit={codeForm.handleSubmit((v) => verify.mutate(v.code))} className="space-y-4">
        <ErrorAlert error={verify.error} />
        {enrolment.totp ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{t('enrol.totp_scan')}</p>
            <img
              src={enrolment.totp.qrDataUrl}
              alt={t('enrol.totp_qr_alt')}
              width={200}
              height={200}
              className="mx-auto rounded-md border bg-white p-2"
            />
            <p className="text-xs text-muted-foreground">
              {t('enrol.totp_manual')}{' '}
              <code className="rounded bg-muted px-1 py-0.5 font-mono select-all">
                {enrolment.totp.manualKey}
              </code>
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t('enrol.code_sent', { destination: enrolment.method.destination ?? '' })}
          </p>
        )}
        <Field label={t('fields.code')} error={codeForm.formState.errors.code?.message}>
          {(props) => (
            <Input
              {...props}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              {...codeForm.register('code', {
                required: t('validation.required'),
                minLength: { value: 6, message: t('validation.code_length') },
              })}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => setEnrolment(null)}>
            {t('common:actions.back')}
          </Button>
          <SubmitButton busy={verify.isPending}>{t('enrol.verify')}</SubmitButton>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={choose.handleSubmit((v) => start.mutate(v))} className="space-y-4">
      <ErrorAlert error={start.error} />
      <Field label={t('enrol.method')} hint={t(`enrol.hints.${type}`)}>
        {(props) => (
          <Select {...props} {...choose.register('type')}>
            {available.map((value) => (
              <option key={value} value={value}>
                {t(`mfa.types.${value}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {type === 'whatsapp' ? (
        <Field
          label={t('fields.phone')}
          hint={t('validation.phone_hint')}
          error={choose.formState.errors.destination?.message}
        >
          {(props) => (
            <Input
              {...props}
              type="tel"
              autoComplete="tel"
              {...choose.register('destination', {
                required: t('validation.required'),
                pattern: { value: /^\+[1-9]\d{6,14}$/, message: t('validation.phone_format') },
              })}
            />
          )}
        </Field>
      ) : null}
      <div className="flex justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel}>
            {t('common:actions.cancel')}
          </Button>
        ) : null}
        <SubmitButton busy={start.isPending}>{t('enrol.start')}</SubmitButton>
      </div>
    </form>
  );
}
