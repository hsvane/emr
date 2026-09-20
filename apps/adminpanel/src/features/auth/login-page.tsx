import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';

import { LoginBody } from '@mjolnir/schemas';

import { ErrorAlert, Field, SubmitButton } from '@/components/form';
import { Input } from '@/components/ui/input';
import { typeboxResolver } from '@/lib/forms';

import { authApi, authKeys } from './api.js';
import { AuthCard } from './auth-layout.js';
import { MFA_ENROL_PATH, MFA_PATH } from './session.js';

type Values = LoginBody;

/** Only same-origin panel paths are honoured as a post-login target. */
export function safeFrom(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return '/';
  return value;
}

export function LoginPage() {
  const { t } = useTranslation('auth');
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();
  const form = useForm<Values>({
    defaultValues: { email: '', password: '' },
    resolver: typeboxResolver(LoginBody),
  });

  const login = useMutation({
    mutationFn: (values: Values) => authApi.login(values),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: authKeys.me });
      if (result.state === 'pending_mfa') {
        navigate(MFA_PATH, { replace: true });
      } else if (result.mfa.enrollmentRequired) {
        navigate(MFA_ENROL_PATH, { replace: true });
      } else {
        navigate(safeFrom(params.get('from')), { replace: true });
      }
    },
  });

  return (
    <AuthCard
      title={t('login.title')}
      description={t('login.description')}
      footer={
        <Link to="/forgot-password" className="underline">
          {t('login.forgot')}
        </Link>
      }
    >
      <form onSubmit={form.handleSubmit((values) => login.mutate(values))} className="space-y-4">
        <ErrorAlert error={login.error} />
        <Field label={t('fields.email')} error={form.formState.errors.email?.message}>
          {(props) => (
            <Input
              {...props}
              type="email"
              autoComplete="username"
              autoFocus
              {...form.register('email')}
            />
          )}
        </Field>
        <Field label={t('fields.password')} error={form.formState.errors.password?.message}>
          {(props) => (
            <Input
              {...props}
              type="password"
              autoComplete="current-password"
              {...form.register('password')}
            />
          )}
        </Field>
        <SubmitButton busy={login.isPending} className="w-full">
          {t('login.submit')}
        </SubmitButton>
      </form>
    </AuthCard>
  );
}
