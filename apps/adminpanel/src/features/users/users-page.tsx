/** Users of the tenant (spec §11.1): search, filter, create, invite, and pending invitations. */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';

import { CreateInvitationBody } from '@mjolnir/schemas';

import { useConfirm } from '@/components/confirm-dialog';
import { ErrorAlert, Field, PageHeader, SubmitButton } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { UserAvatar } from '@/components/user-avatar';
import { useFormatters } from '@/lib/format';
import { applyServerErrors, typeboxResolver } from '@/lib/forms';

import {
  invitationsQuery,
  userKeys,
  usersApi,
  usersQuery,
  type UserFilters,
  type UserStatus,
} from './api.js';
import { NewPasswordFields } from '../auth/password-fields.js';
import { useAuth } from '../auth/session.js';
import { StepUpCancelled, useStepUp } from '../auth/step-up.js';
import { rolesQuery } from '../roles/api.js';

const STATUSES: UserStatus[] = ['active', 'invited', 'disabled'];

function isStatus(value: string | null): value is UserStatus {
  return value !== null && (STATUSES as string[]).includes(value);
}

export function UsersPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [inviting, setInviting] = useState(false);
  const [creating, setCreating] = useState(false);
  const status = params.get('status');
  const filters: UserFilters = {
    q: params.get('q') ?? undefined,
    status: isStatus(status) ? status : undefined,
    cursor: params.get('cursor') ?? undefined,
  };
  const [search, setSearch] = useState(filters.q ?? '');

  const setFilter = (next: Partial<Record<'q' | 'status' | 'cursor', string | undefined>>) => {
    const merged = new URLSearchParams(params);
    merged.delete('cursor');
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value);
      else merged.delete(key);
    }
    setParams(merged);
  };

  const users = useQuery({ ...usersQuery(filters), placeholderData: keepPreviousData });
  const formatters = useFormatters();
  const canWrite = can('users.write');

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('users.title')}
        description={t('users.description')}
        actions={
          canWrite ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setCreating(true)}>
                <UserPlus />
                {t('users.create')}
              </Button>
              <Button onClick={() => setInviting(true)}>
                <Plus />
                {t('users.invite')}
              </Button>
            </div>
          ) : null
        }
      />
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setFilter({ q: search.trim() || undefined });
        }}
      >
        <Field label={t('users.search')} className="min-w-64 flex-1">
          {(props) => (
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                {...props}
                type="search"
                className="pl-8"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          )}
        </Field>
        <Field label={t('users.status')}>
          {(props) => (
            <Select
              {...props}
              value={filters.status ?? ''}
              onChange={(e) => setFilter({ status: e.target.value || undefined })}
            >
              <option value="">{t('users.all_statuses')}</option>
              {STATUSES.map((value) => (
                <option key={value} value={value}>
                  {t(`users.statuses.${value}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Button type="submit" variant="outline">
          {t('actions.search')}
        </Button>
      </form>

      <ErrorAlert error={users.error} />
      {users.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : users.data ? (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('users.name')}</TableHead>
                <TableHead>{t('users.roles')}</TableHead>
                <TableHead>{t('users.status')}</TableHead>
                <TableHead>{t('users.last_login')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.data.items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground">
                    {t('state.empty')}
                  </TableCell>
                </TableRow>
              ) : null}
              {users.data.items.map((user) => (
                <TableRow key={user.id}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <UserAvatar user={user} />
                      <div className="min-w-0">
                        <Link to={`/users/${user.id}`} className="font-medium hover:underline">
                          {user.name || user.email}
                        </Link>
                        <div className="text-xs text-muted-foreground">{user.email}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {user.roles.map((role) => (
                        <Badge key={role} variant="outline">
                          {role}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={user.status === 'active' ? 'secondary' : 'outline'}>
                      {t(`users.statuses.${user.status}`)}
                    </Badge>
                  </TableCell>
                  <TableCell title={formatters.dateTime(user.lastLoginAt)}>
                    {user.lastLoginAt ? formatters.ago(user.lastLoginAt) : t('users.never')}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex justify-end gap-2">
            {filters.cursor ? (
              <Button variant="outline" size="sm" onClick={() => setFilter({})}>
                {t('pagination.first')}
              </Button>
            ) : null}
            {users.data.nextCursor ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const merged = new URLSearchParams(params);
                  merged.set('cursor', users.data.nextCursor ?? '');
                  setParams(merged);
                }}
              >
                {t('pagination.next')}
              </Button>
            ) : null}
          </div>
        </>
      ) : null}

      {canWrite ? <InvitationsCard /> : null}
      {canWrite ? <InviteDialog open={inviting} onOpenChange={setInviting} /> : null}
      {canWrite ? <CreateUserDialog open={creating} onOpenChange={setCreating} /> : null}
    </div>
  );
}

function InvitationsCard() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const formatters = useFormatters();
  const { confirm, dialog } = useConfirm();
  const invitations = useQuery(invitationsQuery());
  const roles = useQuery(rolesQuery());
  const revoke = useMutation({
    mutationFn: (id: string) => usersApi.revokeInvitation(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: userKeys.invitations }),
  });
  const pending = (invitations.data ?? []).filter((i) => i.acceptedAt === null);
  const roleName = (id: string) => roles.data?.find((r) => r.id === id)?.name ?? '';

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('users.invitations')}</CardTitle>
        <CardDescription>{t('users.invitations_description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ErrorAlert error={invitations.error ?? revoke.error} />
        {invitations.isPending ? (
          <Skeleton className="h-12 w-full" />
        ) : pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('users.no_invitations')}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('auth:fields.email')}</TableHead>
                <TableHead>{t('users.role')}</TableHead>
                <TableHead>{t('users.expires')}</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {pending.map((invitation) => (
                <TableRow key={invitation.id}>
                  <TableCell>{invitation.email}</TableCell>
                  <TableCell>{roleName(invitation.roleId)}</TableCell>
                  <TableCell>{formatters.dateTime(invitation.expiresAt)}</TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={revoke.isPending}
                      onClick={() =>
                        void confirm({
                          title: t('users.revoke_invitation_title', { email: invitation.email }),
                          description: t('users.revoke_invitation_confirm'),
                          confirmLabel: t('users.revoke_invitation'),
                        }).then((ok) => ok && revoke.mutate(invitation.id))
                      }
                    >
                      {t('users.revoke_invitation')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
      {dialog}
    </Card>
  );
}

function InviteDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const roles = useQuery(rolesQuery());
  const form = useForm<CreateInvitationBody>({
    defaultValues: { email: '', roleId: '' },
    resolver: typeboxResolver(CreateInvitationBody),
  });
  const invite = useMutation({
    mutationFn: (values: CreateInvitationBody) => usersApi.invite(values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: userKeys.invitations });
      form.reset();
      onOpenChange(false);
    },
    onError: (error) => {
      applyServerErrors(form.setError, error);
    },
  });
  const assignable = (roles.data ?? []).filter((role) => role.key !== 'owner');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={form.handleSubmit((v) => invite.mutate(v))} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('users.invite')}</DialogTitle>
            <DialogDescription>{t('users.invite_description')}</DialogDescription>
          </DialogHeader>
          <ErrorAlert error={invite.error ?? roles.error} />
          <Field label={t('auth:fields.email')} error={form.formState.errors.email?.message}>
            {(props) => <Input {...props} type="email" autoFocus {...form.register('email')} />}
          </Field>
          <Field label={t('users.role')} error={form.formState.errors.roleId?.message}>
            {(props) => (
              <Select {...props} {...form.register('roleId')}>
                <option value="">—</option>
                {assignable.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('actions.cancel')}
            </Button>
            <SubmitButton busy={invite.isPending}>{t('users.send_invitation')}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface CreateUserValues {
  email: string;
  name: string;
  roleKey: string;
  password: string;
  confirm: string;
}

const EMPTY_USER: CreateUserValues = { email: '', name: '', roleKey: '', password: '', confirm: '' };

/** Creates an account with a password chosen by the administrator: no invitation email. */
function CreateUserDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { t } = useTranslation();
  const { run } = useStepUp();
  const queryClient = useQueryClient();
  const roles = useQuery(rolesQuery());
  const form = useForm<CreateUserValues>({ defaultValues: EMPTY_USER });
  const create = useMutation({
    mutationFn: (values: CreateUserValues) =>
      run(() =>
        usersApi.create({
          email: values.email.trim(),
          name: values.name.trim(),
          password: values.password,
          roles: [values.roleKey],
        }),
      ),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: userKeys.all }),
        // A pending invitation for the same address is replaced by the new account.
        queryClient.invalidateQueries({ queryKey: userKeys.invitations }),
      ]);
      form.reset(EMPTY_USER);
      onOpenChange(false);
    },
    onError: (error) => {
      applyServerErrors(form.setError, error);
    },
  });
  // Cancelling the password prompt is not an error worth showing.
  const error = create.error instanceof StepUpCancelled ? null : create.error;
  const assignable = (roles.data ?? []).filter((role) => role.key !== 'owner');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto">
        <form onSubmit={form.handleSubmit((v) => create.mutate(v))} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('users.create')}</DialogTitle>
            <DialogDescription>{t('users.create_description')}</DialogDescription>
          </DialogHeader>
          <ErrorAlert error={error ?? roles.error} />
          <Field label={t('auth:fields.email')} error={form.formState.errors.email?.message}>
            {(props) => (
              <Input
                {...props}
                type="email"
                autoFocus
                autoComplete="off"
                {...form.register('email', { required: t('auth:validation.required') })}
              />
            )}
          </Field>
          <Field label={t('auth:fields.name')} error={form.formState.errors.name?.message}>
            {(props) => (
              <Input
                {...props}
                autoComplete="off"
                {...form.register('name', {
                  required: t('auth:validation.required'),
                  maxLength: { value: 200, message: t('auth:validation.too_long') },
                })}
              />
            )}
          </Field>
          <Field label={t('users.role')} error={form.formState.errors.roleKey?.message}>
            {(props) => (
              <Select
                {...props}
                {...form.register('roleKey', { required: t('auth:validation.required') })}
              >
                <option value="">—</option>
                {assignable.map((role) => (
                  <option key={role.id} value={role.key}>
                    {role.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <NewPasswordFields
            register={form.register}
            watch={form.watch}
            errors={form.formState.errors}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('actions.cancel')}
            </Button>
            <SubmitButton busy={create.isPending}>{t('users.create_submit')}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
