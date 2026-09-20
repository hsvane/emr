/** Create or edit a role with its permission matrix (spec §11.2, §9.7). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';

import { PLATFORM_PERMISSIONS, TENANT_PERMISSIONS, type Permission } from '@mjolnir/schemas';

import { useConfirm } from '@/components/confirm-dialog';
import { ErrorAlert, Field, PageHeader, SubmitButton } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

import { roleKeys, roleQuery, rolesApi, type Role } from './api.js';
import { useAuth } from '../auth/session.js';

/** Seeded roles whose permissions may be edited; the others are fixed (spec §11.2). */
const EDITABLE_SYSTEM_ROLES = ['admin', 'member', 'viewer'];

interface Values {
  key: string;
  name: string;
  description: string;
  permissions: string[];
}

function valuesOf(role: Role | undefined): Values {
  return {
    key: role?.key ?? '',
    name: role?.name ?? '',
    description: role?.description ?? '',
    permissions: role?.permissions ?? [],
  };
}

/** Groups `users.read` under `users`, `platform.tenants.read` under `platform.tenants`. */
function groupOf(permission: Permission): string {
  const parts = permission.split('.');
  return parts.slice(0, -1).join('.');
}

export function RoleEditPage() {
  const { id } = useParams();
  if (!id) return <RoleForm />;
  return <ExistingRole id={id} />;
}

function ExistingRole({ id }: { id: string }) {
  const role = useQuery(roleQuery(id));
  if (role.isPending) return <Skeleton className="h-40 w-full" />;
  if (role.isError) return <ErrorAlert error={role.error} />;
  return <RoleForm role={role.data} />;
}

function RoleForm({ role }: { role?: Role }) {
  const { t } = useTranslation();
  const { me } = useAuth();
  const { confirm, dialog } = useConfirm();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const locked = role?.isSystem === true && !EDITABLE_SYSTEM_ROLES.includes(role.key);
  const form = useForm<Values>({ defaultValues: valuesOf(role) });
  useEffect(() => {
    form.reset(valuesOf(role));
  }, [form, role]);

  const groups = useMemo(() => {
    const catalog = me.tenant.isSystem
      ? [...TENANT_PERMISSIONS, ...PLATFORM_PERMISSIONS]
      : TENANT_PERMISSIONS;
    const map = new Map<string, Permission[]>();
    for (const permission of catalog) {
      const group = groupOf(permission);
      map.set(group, [...(map.get(group) ?? []), permission]);
    }
    return [...map.entries()];
  }, [me.tenant.isSystem]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: roleKeys.all });
  const save = useMutation({
    mutationFn: (values: Values) =>
      role
        ? rolesApi.update(role.id, {
            name: values.name,
            description: values.description || null,
            permissions: values.permissions,
          })
        : rolesApi.create({
            key: values.key,
            name: values.name,
            description: values.description || null,
            permissions: values.permissions,
          }),
    onSuccess: async (saved) => {
      await invalidate();
      if (!role) navigate(`/roles/${saved.id}`, { replace: true });
      else form.reset(valuesOf(saved));
    },
  });
  const remove = useMutation({
    mutationFn: () => {
      if (!role) throw new Error('no role');
      return rolesApi.remove(role.id);
    },
    onSuccess: async () => {
      await invalidate();
      navigate('/roles', { replace: true });
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={role ? role.name : t('roles.create')}
        description={role ? role.key : t('roles.create_description')}
        actions={
          <Button asChild variant="outline">
            <Link to="/roles">{t('actions.back')}</Link>
          </Button>
        }
      />
      <form onSubmit={form.handleSubmit((v) => save.mutate(v))} className="space-y-6">
        <ErrorAlert error={save.error ?? remove.error} />
        {locked ? (
          <Alert>
            <AlertDescription>{t('roles.locked')}</AlertDescription>
          </Alert>
        ) : null}
        {save.isSuccess && role && !form.formState.isDirty ? (
          <Alert>
            <AlertDescription>{t('state.saved')}</AlertDescription>
          </Alert>
        ) : null}
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{t('roles.details')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {!role ? (
                <Field
                  label={t('roles.key')}
                  hint={t('roles.key_hint')}
                  error={form.formState.errors.key?.message}
                >
                  {(props) => (
                    <Input
                      {...props}
                      autoFocus
                      {...form.register('key', {
                        required: t('auth:validation.required'),
                        pattern: {
                          value: /^[a-z][a-z0-9_]{1,63}$/,
                          message: t('roles.key_format'),
                        },
                      })}
                    />
                  )}
                </Field>
              ) : null}
              <Field label={t('roles.name')} error={form.formState.errors.name?.message}>
                {(props) => (
                  <Input
                    {...props}
                    disabled={locked}
                    {...form.register('name', {
                      required: t('auth:validation.required'),
                      maxLength: { value: 120, message: t('auth:validation.too_long') },
                    })}
                  />
                )}
              </Field>
              <Field
                label={t('roles.description_label')}
                error={form.formState.errors.description?.message}
              >
                {(props) => (
                  <Textarea
                    {...props}
                    disabled={locked}
                    rows={3}
                    {...form.register('description', {
                      maxLength: { value: 500, message: t('auth:validation.too_long') },
                    })}
                  />
                )}
              </Field>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t('roles.permissions')}</CardTitle>
              <CardDescription>{t('roles.permissions_description')}</CardDescription>
            </CardHeader>
            <CardContent>
              <Controller
                control={form.control}
                name="permissions"
                render={({ field }) => (
                  <div className="grid gap-4">
                    {groups.map(([group, permissions]) => (
                      <fieldset key={group} className="space-y-2">
                        <legend className="text-sm font-medium">
                          {t(`permission_groups.${group}`)}
                        </legend>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {permissions.map((permission) => {
                            const inputId = `perm-${permission}`;
                            return (
                              <div key={permission} className="flex items-center gap-2">
                                <Checkbox
                                  id={inputId}
                                  disabled={locked}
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
                      </fieldset>
                    ))}
                  </div>
                )}
              />
            </CardContent>
          </Card>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SubmitButton busy={save.isPending} disabled={locked || !form.formState.isDirty}>
            {role ? t('actions.save') : t('roles.create')}
          </SubmitButton>
          {role && !role.isSystem ? (
            <Button
              type="button"
              variant="destructive"
              disabled={remove.isPending}
              onClick={() =>
                void confirm({
                  title: t('roles.delete_title', { name: role.name }),
                  description: t('roles.delete_confirm'),
                  confirmLabel: t('roles.delete'),
                }).then((ok) => ok && remove.mutate())
              }
            >
              {t('roles.delete')}
            </Button>
          ) : null}
        </div>
      </form>
      {dialog}
    </div>
  );
}
