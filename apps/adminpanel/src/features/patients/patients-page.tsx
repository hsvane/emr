/** Patients: smart lists, saved lists, search and filters over a compact table (plan/15, screen 02). */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquare, Plus, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';

import { useConfirm } from '@/components/confirm-dialog';
import { ErrorAlert, PageHeader } from '@/components/form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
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
import { useFormatters } from '@/lib/format';
import { cn } from '@/lib/utils';

import {
  AGE_GROUP_CODES,
  BUILTIN_LISTS,
  FILTER_KEYS,
  patientKeys,
  patientsApi,
  patientsQuery,
  roundsQuery,
  savedListsQuery,
  type PatientFilters,
  type SavedList,
} from './api.js';
import { useAuth } from '../auth/session.js';
import { activeEntries, catalogLabels, catalogQuery, labelOf } from '../emr/api.js';
import { useOrg, useOrgFilter } from '../emr/org-context.js';
import { FlagBadge, StatusBadge } from '../emr/status-badge.js';

/** Filters that a saved list stores (the organization travels as the list's own field). */
const SAVED_KEYS = ['list', 'q', 'specialty', 'ageGroup', 'roundId'] as const;
type SavedKey = (typeof SAVED_KEYS)[number];

export function PatientsPage() {
  const { t, i18n } = useTranslation('patients');
  const { can } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const formatters = useFormatters();
  const orgFilter = useOrgFilter();
  const { selected, defaultOrganizationId } = useOrg();
  const [params, setParams] = useSearchParams();
  const { confirm, dialog } = useConfirm();
  const [saving, setSaving] = useState(false);

  const filters = useMemo<PatientFilters>(() => {
    const out: PatientFilters = { ...orgFilter };
    for (const key of FILTER_KEYS) {
      const value = params.get(key);
      if (value && key !== 'organizationId') out[key] = value;
    }
    out.list ??= 'active';
    return out;
  }, [params, orgFilter]);
  const list = filters.list ?? 'active';

  function setFilter(patch: Partial<Record<SavedKey, string | undefined>>) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(patch)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  }

  const patients = useInfiniteQuery(patientsQuery(filters));
  const saved = useQuery(savedListsQuery());
  const rounds = useQuery(roundsQuery(orgFilter.organizationId));
  const specialties = useQuery(catalogQuery('specialty'));
  const municipalities = useQuery(catalogQuery('municipality'));
  const municipalityLabels = catalogLabels(municipalities.data, i18n.language);

  const removeSaved = useMutation({
    mutationFn: patientsApi.deleteList,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: patientKeys.saved }),
  });

  const rows = patients.data?.pages.flatMap((page) => page.items) ?? [];
  const saveOrganizationId = selected?.id ?? defaultOrganizationId ?? '';

  function applySaved(item: SavedList) {
    const next = new URLSearchParams();
    for (const key of SAVED_KEYS) {
      const value = item.filter[key];
      if (typeof value === 'string' && value) next.set(key, value);
    }
    setParams(next, { replace: true });
  }

  function isSavedActive(item: SavedList): boolean {
    return SAVED_KEYS.every((key) => {
      const value = item.filter[key];
      return (typeof value === 'string' ? value : '') === (params.get(key) ?? '');
    });
  }

  /** The WhatsApp page reads back exactly the keys sent to `GET /v1/patients`. */
  function messageThisList() {
    const out = new URLSearchParams();
    for (const key of FILTER_KEYS) {
      const value = filters[key];
      if (value) out.set(key, value);
    }
    void navigate(`/whatsapp?${out.toString()}`);
  }

  const itemClass = (active: boolean) =>
    cn(
      'min-h-11 rounded-md px-3 py-2 text-left text-sm whitespace-nowrap',
      active ? 'bg-primary font-semibold text-primary-foreground' : 'hover:bg-muted',
    );

  const smartListButton = (value: string, label: string) => (
    <button
      key={value}
      type="button"
      onClick={() => setFilter({ list: value === 'active' ? undefined : value })}
      aria-pressed={list === value}
      className={cn(itemClass(list === value), 'shrink-0 lg:w-full')}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <>
            {can('whatsapp.send') ? (
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={messageThisList}
              >
                <MessageSquare aria-hidden="true" />
                {t('message_list')}
              </Button>
            ) : null}
            {can('patients.write') ? (
              <Button asChild className="min-h-11">
                <Link
                  to={
                    params.get('roundId')
                      ? `/patients/new?roundId=${encodeURIComponent(params.get('roundId') ?? '')}`
                      : '/patients/new'
                  }
                >
                  <Plus aria-hidden="true" />
                  {t('new_patient')}
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside aria-label={t('smart_lists')} className="min-w-0 space-y-2">
          <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            {t('smart_lists')}
          </h2>
          <div className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
            {BUILTIN_LISTS.map((value) => smartListButton(value, t(`lists.${value}`)))}
            {(rounds.data ?? []).map((round) => smartListButton(`round:${round.id}`, round.name))}
            {(saved.data ?? []).map((item) => (
              <div key={item.id} className="flex shrink-0 items-center lg:w-full">
                <button
                  type="button"
                  onClick={() => applySaved(item)}
                  aria-pressed={isSavedActive(item)}
                  className={cn(itemClass(isSavedActive(item)), 'flex-1')}
                >
                  {item.name}
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('delete_list', { name: item.name })}
                  onClick={async () => {
                    if (await confirm({ title: t('delete_list_confirm', { name: item.name }) })) {
                      removeSaved.mutate(item.id);
                    }
                  }}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
          <Button
            type="button"
            variant="link"
            className="h-auto min-h-11 px-3"
            onClick={() => setSaving(true)}
            disabled={!saveOrganizationId}
          >
            {t('save_list')}
          </Button>
        </aside>

        <section className="min-w-0 space-y-3">
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-48 flex-1">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                aria-label={t('search')}
                placeholder={t('search')}
                className="min-h-11 pl-9"
                value={params.get('q') ?? ''}
                onChange={(event) => setFilter({ q: event.target.value || undefined })}
              />
            </div>
            <Select
              aria-label={t('filter_specialty')}
              className="min-h-11 w-auto"
              value={params.get('specialty') ?? ''}
              onChange={(event) => setFilter({ specialty: event.target.value || undefined })}
            >
              <option value="">{t('all_specialties')}</option>
              {activeEntries(specialties.data).map((entry) => (
                <option key={entry.code} value={entry.code}>
                  {labelOf(entry.labels, i18n.language, entry.code)}
                </option>
              ))}
            </Select>
            <Select
              aria-label={t('filter_age')}
              className="min-h-11 w-auto"
              value={params.get('ageGroup') ?? ''}
              onChange={(event) => setFilter({ ageGroup: event.target.value || undefined })}
            >
              <option value="">{t('all_ages')}</option>
              {AGE_GROUP_CODES.map((code) => (
                <option key={code} value={code}>
                  {t(`age_groups.${code}`)}
                </option>
              ))}
            </Select>
            <Select
              aria-label={t('filter_round')}
              className="min-h-11 w-auto"
              value={params.get('roundId') ?? ''}
              onChange={(event) => setFilter({ roundId: event.target.value || undefined })}
            >
              <option value="">{t('all_rounds')}</option>
              {(rounds.data ?? []).map((round) => (
                <option key={round.id} value={round.id}>
                  {round.name}
                </option>
              ))}
            </Select>
          </div>

          <ErrorAlert error={patients.error} />

          <div className="overflow-x-auto rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('columns.patient')}</TableHead>
                  <TableHead>{t('columns.diagnosis')}</TableHead>
                  <TableHead>{t('columns.status')}</TableHead>
                  <TableHead>{t('columns.last_done')}</TableHead>
                  <TableHead>{t('columns.next_step')}</TableHead>
                  <TableHead>{t('columns.from_support')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {patients.isPending
                  ? Array.from({ length: 5 }, (_, index) => (
                      <TableRow key={index}>
                        <TableCell colSpan={6}>
                          <Skeleton className="h-8 w-full" />
                        </TableCell>
                      </TableRow>
                    ))
                  : null}
                {!patients.isPending && rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                      {t('empty')}
                    </TableCell>
                  </TableRow>
                ) : null}
                {rows.map((row) => {
                  const support = [
                    row.support.lodging ? t('support.lodging') : null,
                    row.support.transport ? t('support.transport') : null,
                    row.support.financial ? t('support.financial') : null,
                  ].filter(Boolean);
                  const step = row.nextStep;
                  return (
                    <TableRow key={row.id}>
                      <TableCell>
                        <Link
                          to={`/patients/${row.id}`}
                          className="block min-h-11 py-1 font-semibold text-primary hover:underline"
                        >
                          {row.displayName}
                          <span className="block font-mono text-xs font-normal text-muted-foreground">
                            {row.mrn} ·{' '}
                            {t('age_short', { years: row.ageYears, months: row.ageMonths })}
                          </span>
                        </Link>
                      </TableCell>
                      <TableCell>
                        {row.cleftDiagnosis ? (
                          <>
                            <span className="font-mono text-xs">{row.cleftDiagnosis.code}</span>
                            {row.cleftDiagnosis.side ? (
                              <span className="block text-xs text-muted-foreground">
                                {t(`sides.${row.cleftDiagnosis.side}`)}
                              </span>
                            ) : null}
                          </>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={row.candidacyStatus} />
                      </TableCell>
                      <TableCell className="text-sm">
                        {row.lastDone ? (
                          <>
                            {row.lastDone.text}
                            <span className="block font-mono text-xs text-muted-foreground">
                              {formatters.date(row.lastDone.at)}
                            </span>
                          </>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell className="text-sm">
                        {step ? (
                          <>
                            <span className={step.overdue ? 'font-semibold text-destructive' : ''}>
                              {step.what}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {labelOf(
                                specialties.data?.find((s) => s.code === step.specialtyCode)
                                  ?.labels,
                                i18n.language,
                                step.specialtyCode,
                              )}
                              {step.dueDate ? (
                                <span
                                  className={cn(
                                    'font-mono',
                                    step.overdue && 'font-semibold text-destructive',
                                  )}
                                >
                                  {' · '}
                                  {formatters.wall.date(step.dueDate)}
                                </span>
                              ) : null}
                            </span>
                          </>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell className="text-sm">
                        <div className="flex flex-wrap items-center gap-1">
                          <span>
                            {row.municipalityCode
                              ? (municipalityLabels.get(row.municipalityCode) ??
                                row.municipalityCode)
                              : (row.cityName ?? '—')}
                          </span>
                          {row.outOfTown ? (
                            <FlagBadge tone="out_of_town">{t('out_of_town')}</FlagBadge>
                          ) : null}
                        </div>
                        {support.length > 0 ? (
                          <span className="block text-xs text-muted-foreground">
                            {support.join(' · ')}
                          </span>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {patients.hasNextPage ? (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={patients.isFetchingNextPage}
                onClick={() => void patients.fetchNextPage()}
              >
                {t('common:actions.load_more')}
              </Button>
            </div>
          ) : null}
        </section>
      </div>

      {saving ? (
        <SaveListDialog
          organizationId={saveOrganizationId}
          filter={Object.fromEntries(
            SAVED_KEYS.flatMap((key) => {
              const value = filters[key];
              return value ? [[key, value]] : [];
            }),
          )}
          onClose={() => setSaving(false)}
        />
      ) : null}
      {dialog}
    </div>
  );
}

function SaveListDialog({
  organizationId,
  filter,
  onClose,
}: {
  organizationId: string;
  filter: Record<string, string>;
  onClose: () => void;
}) {
  const { t } = useTranslation('patients');
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: patientsApi.saveList,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: patientKeys.saved });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) create.mutate({ organizationId, name: name.trim(), filter });
          }}
          className="grid gap-4"
        >
          <DialogHeader>
            <DialogTitle>{t('save_list_title')}</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            aria-label={t('list_name')}
            placeholder={t('list_name')}
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <ErrorAlert error={create.error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:actions.cancel')}
            </Button>
            <Button type="submit" disabled={create.isPending || !name.trim()}>
              {t('common:actions.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
