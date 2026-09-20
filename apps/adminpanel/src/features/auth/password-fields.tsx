/** New password + confirmation, with the client-side half of the policy (spec §9.2). */
import type { FieldErrors, UseFormRegister, UseFormWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { Field } from '@/components/form';
import { Input } from '@/components/ui/input';

export const PASSWORD_MIN_LENGTH = 12;

export interface NewPasswordValues {
  password: string;
  confirm: string;
}

export function NewPasswordFields<T extends NewPasswordValues>({
  register,
  watch,
  errors,
  autoFocus,
}: {
  register: UseFormRegister<T>;
  watch: UseFormWatch<T>;
  errors: FieldErrors<NewPasswordValues>;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation('auth');
  // The generic form type is narrowed to the two fields this component owns.
  const reg = register as unknown as UseFormRegister<NewPasswordValues>;
  const value = watch as unknown as UseFormWatch<NewPasswordValues>;
  return (
    <>
      <Field
        label={t('fields.new_password')}
        hint={t('validation.password_hint', { min: PASSWORD_MIN_LENGTH })}
        error={errors.password?.message}
      >
        {(props) => (
          <Input
            {...props}
            type="password"
            autoComplete="new-password"
            autoFocus={autoFocus}
            {...reg('password', {
              required: t('validation.required'),
              minLength: {
                value: PASSWORD_MIN_LENGTH,
                message: t('validation.password_min', { min: PASSWORD_MIN_LENGTH }),
              },
            })}
          />
        )}
      </Field>
      <Field label={t('fields.confirm_password')} error={errors.confirm?.message}>
        {(props) => (
          <Input
            {...props}
            type="password"
            autoComplete="new-password"
            {...reg('confirm', {
              validate: (confirm) =>
                confirm === value('password') || t('validation.password_match'),
            })}
          />
        )}
      </Field>
    </>
  );
}
