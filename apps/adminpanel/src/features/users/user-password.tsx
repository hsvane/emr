/**
 * Sets another user's password (spec §11.1): an administrator's reset without email. Needs a
 * step-up; the user's sessions end, so they sign in again with the new password.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { ErrorAlert, SubmitButton } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { applyServerErrors } from '@/lib/forms';

import { userKeys, usersApi } from './api.js';
import { NewPasswordFields, type NewPasswordValues } from '../auth/password-fields.js';
import { StepUpCancelled, useStepUp } from '../auth/step-up.js';

const EMPTY: NewPasswordValues = { password: '', confirm: '' };

export function UserPassword({ userId, isSelf }: { userId: string; isSelf: boolean }) {
  const { t } = useTranslation();
  const { run } = useStepUp();
  const queryClient = useQueryClient();
  const form = useForm<NewPasswordValues>({ defaultValues: EMPTY });
  const save = useMutation({
    mutationFn: (values: NewPasswordValues) =>
      run(() => usersApi.setPassword(userId, values.password)),
    onSuccess: async () => {
      form.reset(EMPTY);
      // Every session of the user was ended.
      await queryClient.invalidateQueries({ queryKey: userKeys.sessions(userId) });
    },
    onError: (error) => {
      applyServerErrors(form.setError, error);
    },
  });
  // Cancelling the password prompt is not an error worth showing.
  const error = save.error instanceof StepUpCancelled ? null : save.error;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('users.password')}</CardTitle>
        <CardDescription>
          {isSelf ? t('users.password_self_description') : t('users.password_description')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={form.handleSubmit((v) => save.mutate(v))} className="space-y-4">
          <ErrorAlert error={error} />
          {save.isSuccess && !form.formState.isDirty ? (
            <Alert>
              <AlertDescription>{t('users.password_set')}</AlertDescription>
            </Alert>
          ) : null}
          <NewPasswordFields
            register={form.register}
            watch={form.watch}
            errors={form.formState.errors}
          />
          <SubmitButton busy={save.isPending}>{t('users.password_submit')}</SubmitButton>
        </form>
      </CardContent>
    </Card>
  );
}
