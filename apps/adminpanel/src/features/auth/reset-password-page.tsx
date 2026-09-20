import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';

import { ErrorAlert, SubmitButton } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';

import { authApi } from './api.js';
import { AuthCard } from './auth-layout.js';
import { NewPasswordFields, type NewPasswordValues } from './password-fields.js';

export function ResetPasswordPage() {
  const { t } = useTranslation('auth');
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const form = useForm<NewPasswordValues>({ defaultValues: { password: '', confirm: '' } });
  const reset = useMutation({
    mutationFn: (password: string) => authApi.resetPassword({ token, password }),
  });

  const footer = (
    <Link to="/login" className="underline">
      {t('reset.to_login')}
    </Link>
  );
  if (!token) {
    return (
      <AuthCard title={t('reset.title')} footer={footer}>
        <Alert variant="destructive">
          <AlertDescription>{t('reset.missing_token')}</AlertDescription>
        </Alert>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={t('reset.title')} description={t('reset.description')} footer={footer}>
      {reset.isSuccess ? (
        <Alert>
          <AlertDescription>{t('reset.done')}</AlertDescription>
        </Alert>
      ) : (
        <form onSubmit={form.handleSubmit((v) => reset.mutate(v.password))} className="space-y-4">
          <ErrorAlert error={reset.error} />
          <NewPasswordFields
            register={form.register}
            watch={form.watch}
            errors={form.formState.errors}
            autoFocus
          />
          <SubmitButton busy={reset.isPending} className="w-full">
            {t('reset.submit')}
          </SubmitButton>
        </form>
      )}
    </AuthCard>
  );
}
