import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';

import { ErrorAlert, Field, SubmitButton } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';

import { authApi } from './api.js';
import { AuthCard } from './auth-layout.js';
import { NewPasswordFields, type NewPasswordValues } from './password-fields.js';

interface Values extends NewPasswordValues {
  name: string;
}

export function AcceptInvitationPage() {
  const { t } = useTranslation('auth');
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const form = useForm<Values>({ defaultValues: { name: '', password: '', confirm: '' } });
  const inspect = useQuery({
    queryKey: ['auth', 'invitation', token],
    queryFn: () => authApi.inspectInvitation(token),
    enabled: token !== '',
    retry: false,
    staleTime: Infinity,
  });
  const accept = useMutation({
    mutationFn: (values: Values) =>
      authApi.acceptInvitation({ token, name: values.name, password: values.password }),
  });

  const footer = (
    <Link to="/login" className="underline">
      {t('reset.to_login')}
    </Link>
  );
  if (!token) {
    return (
      <AuthCard title={t('invitation.title')} footer={footer}>
        <Alert variant="destructive">
          <AlertDescription>{t('invitation.missing_token')}</AlertDescription>
        </Alert>
      </AuthCard>
    );
  }
  if (inspect.isPending) {
    return (
      <AuthCard title={t('invitation.title')} footer={footer}>
        <p className="text-sm text-muted-foreground">{t('invitation.checking')}</p>
      </AuthCard>
    );
  }
  if (inspect.isError && !accept.isSuccess) {
    return (
      <AuthCard title={t('invitation.title')} footer={footer}>
        <Alert variant="destructive">
          <AlertDescription>{t('invitation.unusable')}</AlertDescription>
        </Alert>
      </AuthCard>
    );
  }
  return (
    <AuthCard
      title={t('invitation.title')}
      description={t('invitation.description')}
      footer={footer}
    >
      {accept.isSuccess ? (
        <Alert>
          <AlertDescription>{t('invitation.done')}</AlertDescription>
        </Alert>
      ) : (
        <form onSubmit={form.handleSubmit((v) => accept.mutate(v))} className="space-y-4">
          <ErrorAlert error={accept.error} />
          <Field label={t('fields.name')} error={form.formState.errors.name?.message}>
            {(props) => (
              <Input
                {...props}
                autoComplete="name"
                autoFocus
                {...form.register('name', {
                  required: t('validation.required'),
                  maxLength: { value: 200, message: t('validation.too_long') },
                })}
              />
            )}
          </Field>
          <NewPasswordFields
            register={form.register}
            watch={form.watch}
            errors={form.formState.errors}
          />
          <SubmitButton busy={accept.isPending} className="w-full">
            {t('invitation.submit')}
          </SubmitButton>
        </form>
      )}
    </AuthCard>
  );
}
