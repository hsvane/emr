/** Admin › Catalogs (plan/14): coded lists with per-language labels; deactivate, never delete. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { CATALOGS, type CatalogName } from '@mjolnir/schemas';

import { ErrorAlert, Field, PageHeader, SubmitButton } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
import { emrKeys } from '@/features/emr/api';
import { useOrg } from '@/features/emr/org-context';

import { adminApi, catalogAdminQuery, type CatalogEntry } from './api.js';

const STATION_KINDS = ['required', 'optional'] as const;

interface EntryForm {
  code: string;
  en: string;
  es: string;
  sort: string;
  active: boolean;
  organizationId: string;
  defaultMinutes: string;
  kind: string;
}

function formOf(catalog: CatalogName, entry: CatalogEntry | null): EntryForm {
  const meta = entry?.meta ?? {};
  return {
    code: entry?.code ?? '',
    en: entry?.labels.en ?? '',
    es: entry?.labels.es ?? '',
    sort: String(entry?.sort ?? 0),
    active: entry?.active ?? true,
    organizationId: entry?.organizationId ?? '',
    defaultMinutes: typeof meta.defaultMinutes === 'number' ? String(meta.defaultMinutes) : '',
    kind:
      typeof meta.kind === 'string' ? meta.kind : catalog === 'screening_station' ? 'required' : '',
  };
}

export function CatalogsPage() {
  const { t, i18n } = useTranslation('admin');
  const { can } = useAuth();
  const { selected } = useOrg();
  const canManage = can('catalogs.manage');
  const [catalog, setCatalog] = useState<CatalogName>('specialty');
  const [editing, setEditing] = useState<CatalogEntry | 'new' | null>(null);
  const queryClient = useQueryClient();
  const entries = useQuery(catalogAdminQuery(catalog, selected?.id));

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: emrKeys.catalogs }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'catalog'] }),
    ]);
  const toggle = useMutation({
    mutationFn: (entry: CatalogEntry) =>
      adminApi.updateEntry(catalog, entry.id, { active: !entry.active }),
    onSuccess: refresh,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('catalogs.title')}
        description={t('catalogs.description')}
        actions={
          canManage ? (
            <Button className="min-h-11" onClick={() => setEditing('new')}>
              {t('catalogs.add')}
            </Button>
          ) : null
        }
      />
      <div className="grid max-w-md gap-1.5">
        <Field
          label={t('catalogs.catalog')}
          hint={
            selected ? t('catalogs.scope_org', { name: selected.name }) : t('catalogs.scope_global')
          }
        >
          {(props) => (
            <Select
              {...props}
              value={catalog}
              onChange={(e) => setCatalog(e.target.value as CatalogName)}
            >
              {CATALOGS.map((name) => (
                <option key={name} value={name}>
                  {t(`catalogs.names.${name}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <ErrorAlert error={entries.error ?? toggle.error} />
      {entries.isPending ? <Skeleton className="h-40 w-full" /> : null}
      {entries.data ? (
        <Card>
          <CardContent>
            {entries.data.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t('catalogs.empty')}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('catalogs.code')}</TableHead>
                    <TableHead>English</TableHead>
                    <TableHead>Español</TableHead>
                    <TableHead>{t('catalogs.sort')}</TableHead>
                    <TableHead>{t('catalogs.scope')}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {entries.data.map((entry) => (
                    <TableRow key={entry.id} className={entry.active ? '' : 'opacity-60'}>
                      <TableCell className="font-mono">{entry.code}</TableCell>
                      <TableCell>{entry.labels.en}</TableCell>
                      <TableCell>{entry.labels.es ?? '—'}</TableCell>
                      <TableCell>{entry.sort}</TableCell>
                      <TableCell className="space-x-1">
                        <Badge variant={entry.organizationId ? 'secondary' : 'outline'}>
                          {entry.organizationId ? t('catalogs.organization') : t('catalogs.global')}
                        </Badge>
                        {entry.active ? null : (
                          <Badge variant="outline">{t('common.inactive')}</Badge>
                        )}
                        {typeof entry.meta?.defaultMinutes === 'number' ? (
                          <Badge variant="outline">
                            {t('catalogs.minutes', { count: entry.meta.defaultMinutes })}
                          </Badge>
                        ) : null}
                        {typeof entry.meta?.kind === 'string' ? (
                          <Badge variant="outline">
                            {t(`catalogs.station_kinds.${entry.meta.kind}`, {
                              defaultValue: entry.meta.kind,
                            })}
                          </Badge>
                        ) : null}
                      </TableCell>
                      <TableCell className="space-x-2 text-right">
                        {canManage ? (
                          <>
                            <Button
                              variant="outline"
                              className="min-h-11"
                              onClick={() => setEditing(entry)}
                            >
                              {t('common.edit')}
                            </Button>
                            <Button
                              variant="outline"
                              className="min-h-11"
                              disabled={toggle.isPending}
                              onClick={() => toggle.mutate(entry)}
                            >
                              {entry.active ? t('catalogs.deactivate') : t('catalogs.activate')}
                            </Button>
                          </>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            <p className="text-muted-foreground mt-3 text-xs">
              {t('catalogs.labels_shown', { language: i18n.language })}
            </p>
          </CardContent>
        </Card>
      ) : null}
      {editing ? (
        <EntryDialog
          key={editing === 'new' ? 'new' : editing.id}
          catalog={catalog}
          entry={editing === 'new' ? null : editing}
          onSaved={refresh}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

function EntryDialog({
  catalog,
  entry,
  onSaved,
  onClose,
}: {
  catalog: CatalogName;
  entry: CatalogEntry | null;
  onSaved: () => Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useTranslation('admin');
  const { organizations, orgsAll, selected } = useOrg();
  const [form, setForm] = useState<EntryForm>(() => {
    const initial = formOf(catalog, entry);
    // A new entry defaults to the selected organization (global needs `orgs.all`).
    return entry || initial.organizationId
      ? initial
      : { ...initial, organizationId: selected?.id ?? '' };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof EntryForm>(key: K, value: EntryForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const save = useMutation({
    mutationFn: () => {
      const labels: Record<string, string> = { en: form.en.trim() };
      if (form.es.trim()) labels.es = form.es.trim();
      // Only the known meta keys are edited; other keys of an existing entry stay as they are.
      const meta: Record<string, unknown> = { ...(entry?.meta ?? {}) };
      if (catalog === 'procedure') {
        if (form.defaultMinutes) meta.defaultMinutes = Number(form.defaultMinutes);
        else delete meta.defaultMinutes;
      }
      if (catalog === 'screening_station') meta.kind = form.kind;
      const common = {
        labels,
        sort: Number(form.sort) || 0,
        active: form.active,
        meta: Object.keys(meta).length > 0 ? meta : null,
      };
      return entry
        ? adminApi.updateEntry(catalog, entry.id, common)
        : adminApi.createEntry(catalog, {
            ...common,
            code: form.code.trim(),
            organizationId: form.organizationId || null,
          });
    },
    onSuccess: async () => {
      await onSaved();
      onClose();
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!entry && !/^[A-Za-z0-9_.-]+$/.test(form.code.trim()))
      next.code = t('catalogs.code_format');
    if (!form.en.trim()) next.en = t('common.required');
    if (!Number.isInteger(Number(form.sort))) next.sort = t('catalogs.sort_format');
    if (catalog === 'procedure' && form.defaultMinutes && !(Number(form.defaultMinutes) > 0)) {
      next.defaultMinutes = t('catalogs.minutes_format');
    }
    setErrors(next);
    if (Object.keys(next).length === 0) save.mutate();
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{entry ? t('catalogs.edit') : t('catalogs.add')}</DialogTitle>
          <DialogDescription>{t(`catalogs.names.${catalog}`)}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <ErrorAlert error={save.error} />
          <Field
            label={t('catalogs.code')}
            error={errors.code}
            hint={entry ? t('catalogs.code_fixed') : undefined}
          >
            {(props) => (
              <Input
                {...props}
                className="font-mono"
                value={form.code}
                disabled={entry !== null}
                maxLength={64}
                onChange={(e) => set('code', e.target.value)}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`${t('catalogs.label')} (English)`} error={errors.en}>
              {(props) => (
                <Input
                  {...props}
                  value={form.en}
                  maxLength={200}
                  onChange={(e) => set('en', e.target.value)}
                />
              )}
            </Field>
            <Field label={`${t('catalogs.label')} (Español)`}>
              {(props) => (
                <Input
                  {...props}
                  value={form.es}
                  maxLength={200}
                  onChange={(e) => set('es', e.target.value)}
                />
              )}
            </Field>
            <Field label={t('catalogs.sort')} error={errors.sort}>
              {(props) => (
                <Input
                  {...props}
                  inputMode="numeric"
                  value={form.sort}
                  onChange={(e) => set('sort', e.target.value)}
                />
              )}
            </Field>
            {entry ? null : (
              <Field label={t('catalogs.scope')}>
                {(props) => (
                  <Select
                    {...props}
                    value={form.organizationId}
                    onChange={(e) => set('organizationId', e.target.value)}
                  >
                    {orgsAll ? <option value="">{t('catalogs.global')}</option> : null}
                    {organizations
                      .filter((org) => org.kind === 'local')
                      .map((org) => (
                        <option key={org.id} value={org.id}>
                          {org.name}
                        </option>
                      ))}
                  </Select>
                )}
              </Field>
            )}
            {catalog === 'procedure' ? (
              <Field
                label={t('catalogs.default_minutes')}
                error={errors.defaultMinutes}
                hint={t('catalogs.default_minutes_hint')}
              >
                {(props) => (
                  <Input
                    {...props}
                    inputMode="numeric"
                    value={form.defaultMinutes}
                    onChange={(e) => set('defaultMinutes', e.target.value)}
                  />
                )}
              </Field>
            ) : null}
            {catalog === 'screening_station' ? (
              <Field label={t('catalogs.station_kind')}>
                {(props) => (
                  <Select
                    {...props}
                    value={form.kind}
                    onChange={(e) => set('kind', e.target.value)}
                  >
                    {STATION_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {t(`catalogs.station_kinds.${kind}`)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            ) : null}
          </div>
          <div className="flex min-h-11 items-center gap-2">
            <Checkbox
              id="entry-active"
              checked={form.active}
              onCheckedChange={(next) => set('active', next === true)}
            />
            <Label htmlFor="entry-active">{t('common.active')}</Label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <SubmitButton busy={save.isPending} className="min-h-11">
              {t('common.save')}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
