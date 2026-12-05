/** Admin › Organizations (plan/14): local and partner organizations, links and members. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorAlert, Field, PageHeader, SubmitButton } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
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
import { useAuth } from '@/features/auth/session';
import {
  activeEntries,
  catalogQuery,
  emrKeys,
  labelOf,
  organizationsQuery,
} from '@/features/emr/api';

import {
  adminApi,
  membersQuery,
  userSearchQuery,
  type Organization,
  type OrganizationValues,
} from './api.js';

const EMPTY: OrganizationValues = {
  name: '',
  kind: 'local',
  country: 'BO',
  cityMunicipalityCode: null,
  timezone: 'America/La_Paz',
  defaultLocale: 'es',
  mrnPrefix: '',
  active: true,
};

export function OrganizationsPage() {
  const { t } = useTranslation('admin');
  const { can } = useAuth();
  const canManage = can('organizations.manage');
  const orgs = useQuery(organizationsQuery());
  const [editing, setEditing] = useState<Organization | 'new' | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const list = orgs.data ?? [];
  const selected = list.find((org) => org.id === selectedId) ?? null;
  const byId = new Map(list.map((org) => [org.id, org]));

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('organizations.title')}
        description={t('organizations.description')}
        actions={
          canManage ? (
            <Button className="min-h-11" onClick={() => setEditing('new')}>
              {t('organizations.new')}
            </Button>
          ) : null
        }
      />
      <ErrorAlert error={orgs.error} />
      {orgs.isPending ? <Skeleton className="h-40 w-full" /> : null}
      {orgs.isPending
        ? null
        : (['local', 'partner'] as const).map((kind) => {
            const rows = list.filter((org) => org.kind === kind);
            return (
              <Card key={kind}>
                <CardHeader>
                  <CardTitle>{t(`organizations.kinds.${kind}`)}</CardTitle>
                  <CardDescription>{t(`organizations.kinds_hint.${kind}`)}</CardDescription>
                </CardHeader>
                <CardContent>
                  {rows.length === 0 ? (
                    <p className="text-muted-foreground text-sm">{t('organizations.none')}</p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t('organizations.name')}</TableHead>
                          <TableHead>{t('organizations.mrn_prefix')}</TableHead>
                          <TableHead>{t('organizations.country')}</TableHead>
                          <TableHead>{t('organizations.linked')}</TableHead>
                          <TableHead />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {rows.map((org) => (
                          <TableRow
                            key={org.id}
                            data-state={org.id === selectedId ? 'selected' : undefined}
                          >
                            <TableCell className="font-medium">
                              {org.name}{' '}
                              {org.active ? null : (
                                <Badge variant="outline">{t('common.inactive')}</Badge>
                              )}
                            </TableCell>
                            <TableCell className="font-mono">{org.mrnPrefix}</TableCell>
                            <TableCell>{org.country}</TableCell>
                            <TableCell>
                              {org.linkedOrganizationIds
                                .map((id) => byId.get(id)?.name ?? id)
                                .join(', ') || '—'}
                            </TableCell>
                            <TableCell className="space-x-2 text-right">
                              <Button
                                variant="outline"
                                className="min-h-11"
                                onClick={() => setSelectedId(org.id === selectedId ? null : org.id)}
                              >
                                {t('organizations.manage_members')}
                              </Button>
                              {canManage ? (
                                <Button
                                  variant="outline"
                                  className="min-h-11"
                                  onClick={() => setEditing(org)}
                                >
                                  {t('common.edit')}
                                </Button>
                              ) : null}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
            );
          })}
      {selected ? <Members organization={selected} canManage={canManage} /> : null}
      {editing ? (
        <OrganizationDialog
          key={editing === 'new' ? 'new' : editing.id}
          organization={editing === 'new' ? null : editing}
          all={list}
          canManage={canManage}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

function OrganizationDialog({
  organization,
  all,
  canManage,
  onClose,
}: {
  organization: Organization | null;
  all: Organization[];
  canManage: boolean;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation('admin');
  const queryClient = useQueryClient();
  const cities = useQuery(catalogQuery('municipality'));
  const [values, setValues] = useState<OrganizationValues>(
    organization
      ? {
          name: organization.name,
          kind: organization.kind,
          country: organization.country,
          cityMunicipalityCode: organization.cityMunicipalityCode,
          timezone: organization.timezone,
          defaultLocale: organization.defaultLocale,
          mrnPrefix: organization.mrnPrefix,
          active: organization.active,
        }
      : EMPTY,
  );
  const [links, setLinks] = useState<string[]>(organization?.linkedOrganizationIds ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof OrganizationValues>(key: K, value: OrganizationValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  const save = useMutation({
    mutationFn: async () => {
      const saved = organization
        ? await adminApi.updateOrganization(organization.id, values)
        : await adminApi.createOrganization(values);
      const before = [...(organization?.linkedOrganizationIds ?? [])].sort().join(',');
      if ([...links].sort().join(',') !== before) await adminApi.setLinks(saved.id, links);
      return saved;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: emrKeys.organizations }),
        queryClient.invalidateQueries({ queryKey: emrKeys.me }),
      ]);
      onClose();
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!values.name.trim()) next.name = t('common.required');
    if (!/^[A-Z0-9]{2,8}$/.test(values.mrnPrefix))
      next.mrnPrefix = t('organizations.mrn_prefix_format');
    if (!/^[A-Z]{2}$/.test(values.country)) next.country = t('organizations.country_format');
    if (!values.timezone.trim()) next.timezone = t('common.required');
    setErrors(next);
    if (Object.keys(next).length === 0) save.mutate();
  };

  const candidates = all.filter((org) => org.kind !== values.kind && org.id !== organization?.id);

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {organization ? t('organizations.edit') : t('organizations.new')}
          </DialogTitle>
          <DialogDescription>{t('organizations.form_description')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <ErrorAlert error={save.error} />
          <Field label={t('organizations.name')} error={errors.name}>
            {(props) => (
              <Input
                {...props}
                value={values.name}
                maxLength={200}
                onChange={(e) => set('name', e.target.value)}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('organizations.kind')}>
              {(props) => (
                <Select
                  {...props}
                  value={values.kind}
                  disabled={organization !== null}
                  onChange={(e) => {
                    set('kind', e.target.value as 'local' | 'partner');
                    setLinks([]);
                  }}
                >
                  <option value="local">{t('organizations.kinds.local')}</option>
                  <option value="partner">{t('organizations.kinds.partner')}</option>
                </Select>
              )}
            </Field>
            <Field
              label={t('organizations.mrn_prefix')}
              error={errors.mrnPrefix}
              hint={t('organizations.mrn_prefix_hint')}
            >
              {(props) => (
                <Input
                  {...props}
                  className="font-mono"
                  value={values.mrnPrefix}
                  maxLength={8}
                  onChange={(e) => set('mrnPrefix', e.target.value.toUpperCase())}
                />
              )}
            </Field>
            <Field
              label={t('organizations.country')}
              error={errors.country}
              hint={t('organizations.country_hint')}
            >
              {(props) => (
                <Input
                  {...props}
                  className="font-mono"
                  value={values.country}
                  maxLength={2}
                  onChange={(e) => set('country', e.target.value.toUpperCase())}
                />
              )}
            </Field>
            <Field label={t('organizations.city')}>
              {(props) => (
                <Select
                  {...props}
                  value={values.cityMunicipalityCode ?? ''}
                  onChange={(e) => set('cityMunicipalityCode', e.target.value || null)}
                >
                  <option value="">—</option>
                  {activeEntries(cities.data, [values.cityMunicipalityCode]).map((entry) => (
                    <option key={entry.id} value={entry.code}>
                      {labelOf(entry.labels, i18n.language, entry.code)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field
              label={t('organizations.timezone')}
              error={errors.timezone}
              hint={t('organizations.timezone_hint')}
            >
              {(props) => (
                <Input
                  {...props}
                  value={values.timezone}
                  maxLength={64}
                  onChange={(e) => set('timezone', e.target.value)}
                />
              )}
            </Field>
            <Field label={t('organizations.default_locale')}>
              {(props) => (
                <Select
                  {...props}
                  value={values.defaultLocale}
                  onChange={(e) => set('defaultLocale', e.target.value)}
                >
                  <option value="en">English</option>
                  <option value="es">Español</option>
                </Select>
              )}
            </Field>
          </div>
          <div className="flex min-h-11 items-center gap-2">
            <Checkbox
              id="org-active"
              checked={values.active ?? true}
              onCheckedChange={(next) => set('active', next === true)}
            />
            <Label htmlFor="org-active">{t('common.active')}</Label>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">
              {values.kind === 'partner'
                ? t('organizations.links_partner')
                : t('organizations.links_local')}
            </legend>
            {candidates.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t('organizations.none')}</p>
            ) : (
              candidates.map((org) => (
                <div key={org.id} className="flex min-h-11 items-center gap-2">
                  <Checkbox
                    id={`link-${org.id}`}
                    checked={links.includes(org.id)}
                    onCheckedChange={(next) =>
                      setLinks((current) =>
                        next === true
                          ? [...current, org.id]
                          : current.filter((id) => id !== org.id),
                      )
                    }
                  />
                  <Label htmlFor={`link-${org.id}`} className="font-normal">
                    {org.name}
                  </Label>
                </div>
              ))
            )}
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            {canManage ? (
              <SubmitButton busy={save.isPending} className="min-h-11">
                {t('common.save')}
              </SubmitButton>
            ) : null}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Members({ organization, canManage }: { organization: Organization; canManage: boolean }) {
  const { t, i18n } = useTranslation('admin');
  const queryClient = useQueryClient();
  const members = useQuery(membersQuery(organization.id));
  const specialties = useQuery(catalogQuery('specialty'));
  const [q, setQ] = useState('');
  const found = useQuery({ ...userSearchQuery(q), enabled: canManage });
  const specialtyLabel = (code: string) => {
    const entry = specialties.data?.find((item) => item.code === code);
    return entry ? labelOf(entry.labels, i18n.language, code) : code;
  };

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: membersQuery(organization.id).queryKey });
  const add = useMutation({
    mutationFn: (userId: string) => adminApi.addMember(organization.id, userId),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (userId: string) => adminApi.removeMember(organization.id, userId),
    onSuccess: refresh,
  });

  const memberIds = new Set((members.data ?? []).map((member) => member.userId));
  const candidates = (found.data?.items ?? []).filter((user) => !memberIds.has(user.id));

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('organizations.members_of', { name: organization.name })}</CardTitle>
        <CardDescription>{t('organizations.members_description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ErrorAlert error={members.error ?? add.error ?? remove.error} />
        {members.isPending ? <Skeleton className="h-20 w-full" /> : null}
        {members.data && members.data.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('organizations.no_members')}</p>
        ) : null}
        {members.data && members.data.length > 0 ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('organizations.member')}</TableHead>
                <TableHead>{t('organizations.roles')}</TableHead>
                <TableHead>{t('organizations.specialties')}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.data.map((member) => (
                <TableRow key={member.userId}>
                  <TableCell>
                    <div className="font-medium">{member.name || member.email}</div>
                    <div className="text-muted-foreground text-xs">{member.email}</div>
                  </TableCell>
                  <TableCell className="space-x-1">
                    {member.roles.map((role) => (
                      <Badge key={role} variant="outline">
                        {role}
                      </Badge>
                    ))}
                  </TableCell>
                  <TableCell className="space-x-1">
                    {member.specialties.map((code) => (
                      <Badge key={code} variant="secondary">
                        {specialtyLabel(code)}
                      </Badge>
                    ))}
                  </TableCell>
                  <TableCell className="text-right">
                    {canManage ? (
                      <Button
                        variant="outline"
                        className="min-h-11"
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(member.userId)}
                      >
                        {t('organizations.remove_member')}
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
        {canManage ? (
          <div className="space-y-2">
            <Field label={t('organizations.add_member')} hint={t('organizations.add_member_hint')}>
              {(props) => (
                <Input {...props} type="search" value={q} onChange={(e) => setQ(e.target.value)} />
              )}
            </Field>
            <ul className="divide-y rounded-md border">
              {candidates.map((user) => (
                <li key={user.id} className="flex items-center justify-between gap-3 p-2">
                  <span>
                    <span className="font-medium">{user.name || user.email}</span>{' '}
                    <span className="text-muted-foreground text-xs">{user.email}</span>
                  </span>
                  <Button
                    className="min-h-11"
                    disabled={add.isPending}
                    onClick={() => add.mutate(user.id)}
                  >
                    {t('organizations.add')}
                  </Button>
                </li>
              ))}
              {candidates.length === 0 ? (
                <li className="text-muted-foreground p-2 text-sm">{t('organizations.no_users')}</li>
              ) : null}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
