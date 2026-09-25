/** The signed-in user's own profile and security settings (spec §16.2). */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { isLocale } from '@mjolnir/i18n';

import { ErrorAlert, Field, PageHeader, SubmitButton } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { changeLocale } from '@/i18n';
import { env } from '@/lib/env';

import { authApi, authKeys } from './api.js';
import type { Me } from './api.js';
import { NewPasswordFields, type NewPasswordValues } from './password-fields.js';
import { SecuritySection } from './security-section.js';
import { useAuth } from './session.js';
import { useStepUp } from './step-up.js';
import { AvatarField } from '../users/avatar-field.js';

interface ProfileValues {
  name: string;
  locale: string;
  timezone: string;
}

interface PasswordValues extends NewPasswordValues {
  currentPassword: string;
}

export function ProfilePage() {
  const { t } = useTranslation();
  const { me } = useAuth();
  // Support sessions (spec §6.7) have no tenant user behind them: nothing to edit here.
  if (!me.user) {
    return (
      <div className="space-y-6">
        <PageHeader title={t('profile.title')} description={t('impersonation.no_profile')} />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <PageHeader title={t('profile.title')} description={me.user.email} />
      <div className="grid gap-6 lg:grid-cols-2">
        <ProfileForm user={me.user} />
        <PasswordForm />
      </div>
      <SecuritySection />
    </div>
  );
}

function ProfileForm({ user }: { user: NonNullable<Me['user']> }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const form = useForm<ProfileValues>({
    defaultValues: {
      name: user.name,
      locale: user.locale ?? '',
      timezone: user.timezone ?? '',
    },
  });
  const save = useMutation({
    mutationFn: (values: ProfileValues) =>
      authApi.updateProfile({
        name: values.name,
        locale: values.locale || null,
        timezone: values.timezone || null,
      }),
    onSuccess: async (updated) => {
      await queryClient.invalidateQueries({ queryKey: authKeys.me });
      if (!updated.user) return;
      if (updated.user.locale && isLocale(updated.user.locale)) {
        await changeLocale(updated.user.locale);
      }
      form.reset({
        name: updated.user.name,
        locale: updated.user.locale ?? '',
        timezone: updated.user.timezone ?? '',
      });
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('profile.details')}</CardTitle>
        <CardDescription>{t('profile.details_description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <AvatarField
          user={user}
          upload={authApi.setAvatar}
          remove={authApi.removeAvatar}
          onChanged={() => queryClient.invalidateQueries({ queryKey: authKeys.me })}
        />
        <form onSubmit={form.handleSubmit((v) => save.mutate(v))} className="space-y-4">
          <ErrorAlert error={save.error} />
          {save.isSuccess && !form.formState.isDirty ? (
            <Alert>
              <AlertDescription>{t('state.saved')}</AlertDescription>
            </Alert>
          ) : null}
          <Field label={t('auth:fields.name')} error={form.formState.errors.name?.message}>
            {(props) => (
              <Input
                {...props}
                autoComplete="name"
                {...form.register('name', {
                  required: t('auth:validation.required'),
                  maxLength: { value: 200, message: t('auth:validation.too_long') },
                })}
              />
            )}
          </Field>
          <Field label={t('profile.locale')} hint={t('profile.locale_hint')}>
            {(props) => (
              <Select {...props} {...form.register('locale')}>
                <option value="">{t('profile.locale_auto')}</option>
                {env.locales.supported.map((locale) => (
                  <option key={locale} value={locale}>
                    {t(`locale.${locale}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label={t('profile.timezone')}
            hint={t('profile.timezone_hint')}
            error={form.formState.errors.timezone?.message}
          >
            {(props) => (
              <Input
                {...props}
                placeholder={Intl.DateTimeFormat().resolvedOptions().timeZone}
                {...form.register('timezone', {
                  maxLength: { value: 64, message: t('auth:validation.too_long') },
                })}
              />
            )}
          </Field>
          <SubmitButton busy={save.isPending} disabled={!form.formState.isDirty}>
            {t('actions.save')}
          </SubmitButton>
        </form>
      </CardContent>
    </Card>
  );
}

function PasswordForm() {
  const { t } = useTranslation();
  const { run } = useStepUp();
  const form = useForm<PasswordValues>({
    defaultValues: { currentPassword: '', password: '', confirm: '' },
  });
  const change = useMutation({
    mutationFn: (values: PasswordValues) =>
      run(() =>
        authApi.changePassword({
          currentPassword: values.currentPassword,
          newPassword: values.password,
        }),
      ),
    onSuccess: () => form.reset(),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('profile.password')}</CardTitle>
        <CardDescription>{t('profile.password_description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={form.handleSubmit((v) => change.mutate(v))} className="space-y-4">
          <ErrorAlert error={change.error} />
          {change.isSuccess ? (
            <Alert>
              <AlertDescription>{t('profile.password_changed')}</AlertDescription>
            </Alert>
          ) : null}
          <Field
            label={t('auth:fields.current_password')}
            error={form.formState.errors.currentPassword?.message}
          >
            {(props) => (
              <Input
                {...props}
                type="password"
                autoComplete="current-password"
                {...form.register('currentPassword', { required: t('auth:validation.required') })}
              />
            )}
          </Field>
          <NewPasswordFields
            register={form.register}
            watch={form.watch}
            errors={form.formState.errors}
          />
          <SubmitButton busy={change.isPending}>{t('profile.change_password')}</SubmitButton>
        </form>
      </CardContent>
    </Card>
  );
}
