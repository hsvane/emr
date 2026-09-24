/** API keys of the tenant (spec §9.5): list, create (shown once) and revoke, both behind step-up. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Plus } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { TENANT_PERMISSIONS } from '@mjolnir/schemas';

import { useConfirm } from '@/components/confirm-dialog';
import { DatePicker } from '@/components/date-picker';
import { ErrorAlert, Field, PageHeader, SubmitButton } from '@/components/form';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { todayIso, useFormatters } from '@/lib/format';

import { apiKeyKeys, apiKeysApi, apiKeysQuery, type CreatedApiKey } from './api.js';
import { useStepUp } from '../auth/step-up.js';

export function ApiKeysPage() {
  const { t } = useTranslation();
  const { run } = useStepUp();
  const { confirm, dialog } = useConfirm();
  const queryClient = useQueryClient();
  const formatters = useFormatters();
  const keys = useQuery(apiKeysQuery());
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedApiKey | null>(null);
  const revoke = useMutation({
    mutationFn: (id: string) => run(() => apiKeysApi.revoke(id)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: apiKeyKeys.all }),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('api_keys.title')}
        description={t('api_keys.description')}
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus />
            {t('api_keys.create')}
          </Button>
        }
      />
      <ErrorAlert error={keys.error ?? revoke.error} />
      {created ? <CreatedKeyAlert created={created} onDismiss={() => setCreated(null)} /> : null}
      {keys.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('api_keys.name')}</TableHead>
              <TableHead>{t('api_keys.prefix')}</TableHead>
              <TableHead>{t('api_keys.scopes')}</TableHead>
              <TableHead>{t('api_keys.last_used')}</TableHead>
              <TableHead>{t('api_keys.expires')}</TableHead>
              <TableHead className="w-0" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {(keys.data ?? []).length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-muted-foreground">
                  {t('state.empty')}
                </TableCell>
              </TableRow>
            ) : null}
            {(keys.data ?? []).map((key) => (
              <TableRow key={key.id} className={key.revokedAt ? 'opacity-60' : undefined}>
                <TableCell className="font-medium">
                  {key.name}
                  {key.revokedAt ? (
                    <Badge variant="outline" className="ml-2">
                      {t('api_keys.revoked')}
                    </Badge>
                  ) : null}
                </TableCell>
                <TableCell className="font-mono text-xs">{key.prefix}…</TableCell>
                <TableCell>
                  <div className="flex max-w-xs flex-wrap gap-1">
                    {key.scopes.map((scope) => (
                      <Badge key={scope} variant="outline">
                        {scope}
                      </Badge>
                    ))}
                  </div>
                </TableCell>
                <TableCell title={formatters.dateTime(key.lastUsedAt)}>
                  {key.lastUsedAt ? formatters.ago(key.lastUsedAt) : t('api_keys.never')}
                </TableCell>
                <TableCell>
                  {key.expiresAt ? formatters.date(key.expiresAt) : t('api_keys.no_expiry')}
                </TableCell>
                <TableCell>
                  {key.revokedAt ? null : (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={revoke.isPending}
                      onClick={() =>
                        void confirm({
                          title: t('api_keys.revoke_title', { name: key.name }),
                          description: t('api_keys.revoke_confirm'),
                          confirmLabel: t('api_keys.revoke'),
                        }).then((ok) => ok && revoke.mutate(key.id))
                      }
                    >
                      {t('api_keys.revoke')}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {dialog}
      <CreateKeyDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(key) => {
          setCreated(key);
          setCreating(false);
        }}
      />
    </div>
  );
}

function CreatedKeyAlert({
  created,
  onDismiss,
}: {
  created: CreatedApiKey;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <Alert>
      <AlertTitle>{t('api_keys.created_title', { name: created.name })}</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>{t('api_keys.created_description')}</p>
        <div className="flex items-center gap-2">
          <code className="flex-1 rounded bg-muted px-2 py-1 font-mono text-xs break-all select-all">
            {created.key}
          </code>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={async () => {
              await navigator.clipboard.writeText(created.key);
              setCopied(true);
            }}
          >
            {copied ? <Check /> : <Copy />}
            {copied ? t('api_keys.copied') : t('api_keys.copy')}
          </Button>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onDismiss}>
          {t('actions.close')}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

interface Values {
  name: string;
  scopes: string[];
  expiresAt: string;
}

function CreateKeyDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated: (key: CreatedApiKey) => void;
}) {
  const { t } = useTranslation();
  const { run } = useStepUp();
  const queryClient = useQueryClient();
  const form = useForm<Values>({ defaultValues: { name: '', scopes: [], expiresAt: '' } });
  const create = useMutation({
    mutationFn: (values: Values) =>
      run(() =>
        apiKeysApi.create({
          name: values.name,
          scopes: values.scopes,
          expiresAt: values.expiresAt ? new Date(values.expiresAt).toISOString() : null,
        }),
      ),
    onSuccess: async (key) => {
      await queryClient.invalidateQueries({ queryKey: apiKeyKeys.all });
      form.reset();
      onCreated(key);
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto">
        <form onSubmit={form.handleSubmit((v) => create.mutate(v))} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('api_keys.create')}</DialogTitle>
            <DialogDescription>{t('api_keys.create_description')}</DialogDescription>
          </DialogHeader>
          <ErrorAlert error={create.error} />
          <Field label={t('api_keys.name')} error={form.formState.errors.name?.message}>
            {(props) => (
              <Input
                {...props}
                autoFocus
                {...form.register('name', {
                  required: t('auth:validation.required'),
                  maxLength: { value: 120, message: t('auth:validation.too_long') },
                })}
              />
            )}
          </Field>
          <Field
            label={t('api_keys.expires')}
            hint={t('api_keys.expires_hint')}
            error={form.formState.errors.expiresAt?.message}
          >
            {(props) => (
              <Controller
                control={form.control}
                name="expiresAt"
                render={({ field }) => (
                  <DatePicker
                    {...props}
                    value={field.value}
                    onChange={field.onChange}
                    min={todayIso()}
                  />
                )}
              />
            )}
          </Field>
          <Controller
            control={form.control}
            name="scopes"
            rules={{ validate: (v) => v.length > 0 || t('api_keys.scopes_required') }}
            render={({ field, fieldState }) => (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">{t('api_keys.scopes')}</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {TENANT_PERMISSIONS.map((permission) => {
                    const inputId = `scope-${permission}`;
                    return (
                      <div key={permission} className="flex items-center gap-2">
                        <Checkbox
                          id={inputId}
                          checked={field.value.includes(permission)}
                          onCheckedChange={(next) =>
                            field.onChange(
                              next === true
                                ? [...field.value, permission]
                                : field.value.filter((p) => p !== permission),
                            )
                          }
                        />
                        <Label htmlFor={inputId} className="font-normal">
                          {t(`permissions.${permission}`)}
                        </Label>
                      </div>
                    );
                  })}
                </div>
                {fieldState.error ? (
                  <p className="text-sm text-destructive">{fieldState.error.message}</p>
                ) : null}
              </fieldset>
            )}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('actions.cancel')}
            </Button>
            <SubmitButton busy={create.isPending}>{t('api_keys.create')}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
