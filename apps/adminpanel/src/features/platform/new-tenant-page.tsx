/**
 * Provisioning wizard (spec §6.5): slug, name, owner, locale and database mode. An external
 * database can be tested before submitting; provisioning itself runs in the worker and the
 * detail page follows its progress.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { type UseFormRegisterReturn, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import { CreateTenantBody } from '@mjolnir/schemas';

import { ErrorAlert, Field, PageHeader, SubmitButton } from '@/components/form';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { env } from '@/lib/env';
import { applyServerErrors, typeboxResolver } from '@/lib/forms';

import { type DsnCheckResult, type TenantDbMode, platformApi, platformKeys } from './api.js';

const DB_MODES: readonly TenantDbMode[] = ['managed', 'external'];

export function NewTenantPage() {
  const { t } = useTranslation('platform');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const form = useForm<CreateTenantBody>({
    defaultValues: {
      slug: '',
      name: '',
      ownerEmail: '',
      defaultLocale: env.locales.default,
      dbMode: 'managed',
    },
    resolver: typeboxResolver(CreateTenantBody),
  });
  const dbMode = form.watch('dbMode');
  const create = useMutation({
    mutationFn: (values: CreateTenantBody) => {
      // Empty optional strings would fail `minLength`; drop them instead of sending them.
      const body: CreateTenantBody = { ...values };
      if (body.dbMode === 'managed') delete body.dsn;
      if (!body.dsn) delete body.dsn;
      if (!body.readonlyDsn) delete body.readonlyDsn;
      if (!body.defaultLocale) delete body.defaultLocale;
      return platformApi.create(body);
    },
    onSuccess: async (detail) => {
      await queryClient.invalidateQueries({ queryKey: platformKeys.all });
      await navigate(`/platform/tenants/${detail.tenant.id}`);
    },
    onError: (error) => {
      applyServerErrors(form.setError, error);
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader title={t('wizard.title')} description={t('wizard.description')} />
      <form
        onSubmit={form.handleSubmit((values) => create.mutate(values))}
        className="max-w-2xl space-y-6"
      >
        <ErrorAlert error={create.error} />
        <Card>
          <CardHeader>
            <CardTitle>{t('wizard.identity')}</CardTitle>
            <CardDescription>{t('wizard.identity_description')}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <Field
              label={t('tenants.slug')}
              hint={t('wizard.slug_hint')}
              error={form.formState.errors.slug?.message}
            >
              {(props) => (
                <Input {...props} autoFocus autoComplete="off" {...form.register('slug')} />
              )}
            </Field>
            <Field label={t('tenants.name')} error={form.formState.errors.name?.message}>
              {(props) => <Input {...props} {...form.register('name')} />}
            </Field>
            <Field
              label={t('wizard.owner_email')}
              hint={t('wizard.owner_email_hint')}
              error={form.formState.errors.ownerEmail?.message}
            >
              {(props) => <Input {...props} type="email" {...form.register('ownerEmail')} />}
            </Field>
            <Field
              label={t('wizard.default_locale')}
              error={form.formState.errors.defaultLocale?.message}
            >
              {(props) => (
                <Select {...props} {...form.register('defaultLocale')}>
                  {env.locales.supported.map((locale) => (
                    <option key={locale} value={locale}>
                      {locale}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('wizard.database')}</CardTitle>
            <CardDescription>{t('wizard.database_description')}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <Field label={t('tenants.db_mode')} error={form.formState.errors.dbMode?.message}>
              {(props) => (
                <Select {...props} {...form.register('dbMode')}>
                  {DB_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {t(`tenants.db_modes.${mode}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <p className="text-sm text-muted-foreground">{t(`wizard.db_mode_help.${dbMode}`)}</p>
            {dbMode === 'external' ? (
              <DsnField
                label={t('wizard.dsn')}
                hint={t('wizard.dsn_hint')}
                error={form.formState.errors.dsn?.message}
                register={form.register('dsn')}
                value={() => form.getValues('dsn') ?? ''}
              />
            ) : null}
            <DsnField
              label={t('wizard.readonly_dsn')}
              hint={t('wizard.readonly_dsn_hint')}
              error={form.formState.errors.readonlyDsn?.message}
              register={form.register('readonlyDsn')}
              value={() => form.getValues('readonlyDsn') ?? ''}
            />
          </CardContent>
        </Card>

        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void navigate('/platform/tenants')}
          >
            {t('common:actions.cancel')}
          </Button>
          <SubmitButton busy={create.isPending}>{t('wizard.submit')}</SubmitButton>
        </div>
      </form>
    </div>
  );
}

/** A DSN input with a "test" button that reports what the API sees at the other end. */
export function DsnField({
  label,
  hint,
  error,
  register,
  value,
}: {
  label: string;
  hint?: string;
  error?: string | undefined;
  register: UseFormRegisterReturn;
  value: () => string;
}) {
  const { t } = useTranslation('platform');
  const [result, setResult] = useState<DsnCheckResult | null>(null);
  const test = useMutation({
    mutationFn: (dsn: string) => platformApi.testDsn(dsn),
    onSuccess: setResult,
  });
  return (
    <div className="grid gap-2">
      <Field label={label} hint={hint} error={error}>
        {(props) => (
          <div className="flex gap-2">
            <Input
              {...props}
              type="password"
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
              {...register}
              onChange={(e) => {
                setResult(null);
                void register.onChange(e);
              }}
            />
            <Button
              type="button"
              variant="outline"
              disabled={test.isPending}
              onClick={() => {
                const dsn = value().trim();
                if (dsn) test.mutate(dsn);
              }}
            >
              {t('wizard.test_dsn')}
            </Button>
          </div>
        )}
      </Field>
      <ErrorAlert error={test.error} />
      {result ? <DsnCheckSummary result={result} /> : null}
    </div>
  );
}

function DsnCheckSummary({ result }: { result: DsnCheckResult }) {
  const { t } = useTranslation('platform');
  return (
    <Alert variant={result.ok ? 'default' : 'destructive'}>
      <AlertTitle>{result.ok ? t('wizard.dsn_ok') : t('wizard.dsn_failed')}</AlertTitle>
      <AlertDescription>
        {result.ok ? (
          <ul className="list-disc pl-4">
            <li>{t(`wizard.dsn_contents.${result.content}`)}</li>
            {result.schemaVersion !== null ? (
              <li>{t('wizard.dsn_schema_version', { version: result.schemaVersion })}</li>
            ) : null}
            <li>{result.canCreate ? t('wizard.dsn_can_create') : t('wizard.dsn_cannot_create')}</li>
            {result.serverVersion ? <li>{result.serverVersion}</li> : null}
          </ul>
        ) : (
          result.error
        )}
      </AlertDescription>
    </Alert>
  );
}
