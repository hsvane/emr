/** One user (spec §11.1): profile, status, roles, password and forced logout. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';

import { ErrorAlert, Field, PageHeader, SubmitButton } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Select } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { UserAvatar } from '@/components/user-avatar';
import { useFormatters } from '@/lib/format';

import { userKeys, userQuery, usersApi, type User } from './api.js';
import { AvatarField } from './avatar-field.js';
import { UserPassword } from './user-password.js';
import { UserSessions } from './user-sessions.js';
import { UserSpecialties } from '../admin/user-specialties.js';
import { authKeys } from '../auth/api.js';
import { useAuth } from '../auth/session.js';
import { rolesQuery } from '../roles/api.js';

interface Values {
  name: string;
  status: 'active' | 'disabled';
  roles: string[];
}

function valuesOf(user: User): Values {
  return {
    name: user.name,
    status: user.status === 'disabled' ? 'disabled' : 'active',
    roles: user.roles,
  };
}

export function UserDetailPage() {
  const { id = '' } = useParams();
  const user = useQuery(userQuery(id));

  if (user.isPending) return <Skeleton className="h-40 w-full" />;
  if (user.isError) return <ErrorAlert error={user.error} />;
  return <UserDetail user={user.data} />;
}

function UserDetail({ user }: { user: User }) {
  const { t } = useTranslation();
  const { me, can } = useAuth();
  const queryClient = useQueryClient();
  const formatters = useFormatters();
  const roles = useQuery(rolesQuery());
  const canWrite = can('users.write');
  const isSelf = user.id === me.user?.id;

  const form = useForm<Values>({ defaultValues: valuesOf(user) });
  useEffect(() => {
    form.reset(valuesOf(user));
  }, [form, user]);

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: userKeys.all }),
      queryClient.invalidateQueries({ queryKey: userKeys.detail(user.id) }),
      // The header shows the signed-in user's photo.
      isSelf ? queryClient.invalidateQueries({ queryKey: authKeys.me }) : null,
    ]);
  const save = useMutation({
    mutationFn: (values: Values) => {
      const patch: Parameters<typeof usersApi.update>[1] = {};
      if (values.name !== user.name) patch.name = values.name;
      if (values.status !== user.status && user.status !== 'invited') patch.status = values.status;
      const sameRoles =
        values.roles.length === user.roles.length &&
        values.roles.every((r) => user.roles.includes(r));
      if (!sameRoles) patch.roles = values.roles;
      return usersApi.update(user.id, patch);
    },
    onSuccess: invalidate,
  });
  const logout = useMutation({
    mutationFn: () => usersApi.logout(user.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: userKeys.sessions(user.id) }),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <UserAvatar user={user} />
            {user.name || user.email}
          </span>
        }
        description={
          <span className="space-x-2">
            <span>{user.email}</span>
            <Badge variant="outline">{t(`users.statuses.${user.status}`)}</Badge>
          </span>
        }
        actions={
          <Button asChild variant="outline">
            <Link to="/users">{t('actions.back')}</Link>
          </Button>
        }
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t('users.edit')}</CardTitle>
            <CardDescription>
              {t('users.created_on', { date: formatters.dateTime(user.createdAt) })}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <AvatarField
              user={user}
              disabled={!canWrite}
              upload={(file) => usersApi.setAvatar(user.id, file)}
              remove={() => usersApi.removeAvatar(user.id)}
              onChanged={invalidate}
            />
            <form onSubmit={form.handleSubmit((v) => save.mutate(v))} className="space-y-4">
              <ErrorAlert error={save.error ?? roles.error} />
              {save.isSuccess && !form.formState.isDirty ? (
                <Alert>
                  <AlertDescription>{t('state.saved')}</AlertDescription>
                </Alert>
              ) : null}
              <Field label={t('auth:fields.name')} error={form.formState.errors.name?.message}>
                {(props) => (
                  <Input
                    {...props}
                    disabled={!canWrite}
                    {...form.register('name', {
                      required: t('auth:validation.required'),
                      maxLength: { value: 200, message: t('auth:validation.too_long') },
                    })}
                  />
                )}
              </Field>
              <Field label={t('users.status')}>
                {(props) => (
                  <Select
                    {...props}
                    disabled={!canWrite || isSelf || user.status === 'invited'}
                    {...form.register('status')}
                  >
                    <option value="active">{t('users.statuses.active')}</option>
                    <option value="disabled">{t('users.statuses.disabled')}</option>
                  </Select>
                )}
              </Field>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">{t('users.roles')}</legend>
                {roles.isPending ? <Skeleton className="h-8 w-full" /> : null}
                <Controller
                  control={form.control}
                  name="roles"
                  render={({ field }) => (
                    <div className="grid gap-2">
                      {(roles.data ?? []).map((role) => {
                        const checked = field.value.includes(role.key);
                        const inputId = `role-${role.id}`;
                        return (
                          <div key={role.id} className="flex items-start gap-2">
                            <Checkbox
                              id={inputId}
                              checked={checked}
                              disabled={!canWrite || (isSelf && role.key === 'owner')}
                              onCheckedChange={(next) =>
                                field.onChange(
                                  next === true
                                    ? [...field.value, role.key]
                                    : field.value.filter((key) => key !== role.key),
                                )
                              }
                            />
                            <Label htmlFor={inputId} className="grid gap-0.5 font-normal">
                              <span>{role.name}</span>
                              {role.description ? (
                                <span className="text-xs text-muted-foreground">
                                  {role.description}
                                </span>
                              ) : null}
                            </Label>
                          </div>
                        );
                      })}
                    </div>
                  )}
                />
              </fieldset>
              {canWrite ? (
                <SubmitButton busy={save.isPending} disabled={!form.formState.isDirty}>
                  {t('actions.save')}
                </SubmitButton>
              ) : null}
            </form>
          </CardContent>
        </Card>
        <UserSpecialties userId={user.id} />
        {canWrite ? <UserPassword userId={user.id} isSelf={isSelf} /> : null}
        {canWrite ? (
          <Card>
            <CardHeader>
              <CardTitle>{t('users.sessions')}</CardTitle>
              <CardDescription>{t('users.sessions_description')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <UserSessions userId={user.id} />
              <ErrorAlert error={logout.error} />
              {logout.isSuccess ? (
                <Alert>
                  <AlertDescription>{t('users.logged_out')}</AlertDescription>
                </Alert>
              ) : null}
              <Button
                variant="outline"
                disabled={logout.isPending || isSelf}
                onClick={() => logout.mutate()}
              >
                {t('users.force_logout')}
              </Button>
              <p className="text-xs text-muted-foreground">
                {t('users.last_login')}:{' '}
                {user.lastLoginAt ? formatters.dateTime(user.lastLoginAt) : t('users.never')}
              </p>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
