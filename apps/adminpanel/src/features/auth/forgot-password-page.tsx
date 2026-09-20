import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { ErrorAlert, Field, SubmitButton } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';

import { authApi } from './api.js';
import { AuthCard } from './auth-layout.js';

export function ForgotPasswordPage() {
  const { t } = useTranslation('auth');
  const form = useForm<{ email: string }>({ defaultValues: { email: '' } });
  const forgot = useMutation({ mutationFn: (email: string) => authApi.forgotPassword(email) });

  return (
    <AuthCard
      title={t('forgot.title')}
      description={t('forgot.description')}
      footer={
        <Link to="/login" className="underline">
          {t('forgot.back')}
        </Link>
      }
    >
      {forgot.isSuccess ? (
        <Alert>
          <AlertDescription>{t('forgot.sent')}</AlertDescription>
        </Alert>
      ) : (
        <form onSubmit={form.handleSubmit((v) => forgot.mutate(v.email))} className="space-y-4">
          <ErrorAlert error={forgot.error} />
          <Field label={t('fields.email')} error={form.formState.errors.email?.message}>
            {(props) => (
              <Input
                {...props}
                type="email"
                autoComplete="username"
                autoFocus
                {...form.register('email', { required: t('validation.required') })}
              />
            )}
          </Field>
          <SubmitButton busy={forgot.isPending} className="w-full">
            {t('forgot.submit')}
          </SubmitButton>
        </form>
      )}
    </AuthCard>
  );
}
