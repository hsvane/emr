/**
 * Audit log (spec §11.3): every mutation of the tenant, filterable by actor, action, entity and
 * date, with a before/after diff of the entity snapshots.
 */
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { DatePicker } from '@/components/date-picker';
import { ErrorAlert, PageHeader } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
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
import { useDebounced } from '@/lib/use-debounced';

import {
  AUDIT_ACTOR_TYPES,
  type AuditActorType,
  type AuditEntry,
  type AuditFilters,
  auditListQuery,
} from './api.js';
import { diffSnapshots, type DiffKind } from './diff.js';

/** A `date` input is a calendar day; the API wants instants, so the day covers its whole span. */
function dayStart(value: string): string | undefined {
  return value ? new Date(`${value}T00:00:00`).toISOString() : undefined;
}
function dayEnd(value: string): string | undefined {
  return value ? new Date(`${value}T23:59:59.999`).toISOString() : undefined;
}

export function AuditPage() {
  const { t } = useTranslation();
  const [actorType, setActorType] = useState<AuditActorType | ''>('');
  const [action, setAction] = useState('');
  const [entityType, setEntityType] = useState('');
  const [entityId, setEntityId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const debouncedAction = useDebounced(action.trim());
  const debouncedEntityType = useDebounced(entityType.trim());
  const debouncedEntityId = useDebounced(entityId.trim());
  const filters: AuditFilters = {
    actorType: actorType || undefined,
    action: debouncedAction || undefined,
    entityType: debouncedEntityType || undefined,
    entityId: debouncedEntityId || undefined,
    from: dayStart(from),
    to: dayEnd(to),
  };
  const list = useInfiniteQuery(auditListQuery(filters));
  const [selected, setSelected] = useState<AuditEntry | null>(null);
  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader title={t('audit.title')} description={t('audit.description')} />
      <ErrorAlert error={list.error} />
      <div className="flex flex-wrap gap-2">
        <select
          className="h-9 rounded-md border bg-background px-2 text-sm"
          value={actorType}
          onChange={(event) => setActorType(event.target.value as AuditActorType | '')}
          aria-label={t('audit.actor_type')}
        >
          <option value="">{t('audit.any_actor')}</option>
          {AUDIT_ACTOR_TYPES.map((value) => (
            <option key={value} value={value}>
              {t(`enums:audit_actor_type.${value}`)}
            </option>
          ))}
        </select>
        <Input
          className="max-w-[12rem]"
          placeholder={t('audit.action')}
          value={action}
          onChange={(event) => setAction(event.target.value)}
          aria-label={t('audit.action')}
        />
        <Input
          className="max-w-[12rem]"
          placeholder={t('audit.entity_type')}
          value={entityType}
          onChange={(event) => setEntityType(event.target.value)}
          aria-label={t('audit.entity_type')}
        />
        <Input
          className="max-w-[16rem]"
          placeholder={t('audit.entity_id')}
          value={entityId}
          onChange={(event) => setEntityId(event.target.value)}
          aria-label={t('audit.entity_id')}
        />
        <DatePicker
          className="max-w-[12rem]"
          value={from}
          onChange={setFrom}
          max={to || undefined}
          placeholder={t('audit.from')}
          aria-label={t('audit.from')}
        />
        <DatePicker
          className="max-w-[12rem]"
          value={to}
          onChange={setTo}
          min={from || undefined}
          placeholder={t('audit.to')}
          aria-label={t('audit.to')}
        />
      </div>
      {list.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('state.empty')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('audit.when')}</TableHead>
              <TableHead>{t('audit.actor')}</TableHead>
              <TableHead>{t('audit.action')}</TableHead>
              <TableHead>{t('audit.entity')}</TableHead>
              <TableHead className="w-0" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((entry) => (
              <AuditRow key={entry.id} entry={entry} onOpen={() => setSelected(entry)} />
            ))}
          </TableBody>
        </Table>
      )}
      {list.hasNextPage ? (
        <Button
          variant="outline"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {t('actions.load_more')}
        </Button>
      ) : null}
      {selected ? <AuditEntryDialog entry={selected} onClose={() => setSelected(null)} /> : null}
    </div>
  );
}

function ActorLabel({ entry }: { entry: AuditEntry }) {
  const { t } = useTranslation();
  return (
    <span className="flex flex-col">
      <Badge variant="secondary" className="w-fit">
        {t(`enums:audit_actor_type.${entry.actorType}`)}
      </Badge>
      {entry.actorId ? (
        <span className="font-mono text-xs text-muted-foreground" title={entry.actorId}>
          {entry.actorId.slice(0, 8)}…
        </span>
      ) : null}
    </span>
  );
}

function AuditRow({ entry, onOpen }: { entry: AuditEntry; onOpen: () => void }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  return (
    <TableRow className="cursor-pointer" onClick={onOpen}>
      <TableCell title={formatters.dateTime(entry.createdAt)} className="whitespace-nowrap">
        {formatters.ago(entry.createdAt)}
      </TableCell>
      <TableCell>
        <ActorLabel entry={entry} />
      </TableCell>
      <TableCell className="font-mono text-xs">{entry.action}</TableCell>
      <TableCell>
        <span className="font-medium">{entry.entityType}</span>
        {entry.entityId ? (
          <span className="block font-mono text-xs text-muted-foreground" title={entry.entityId}>
            {entry.entityId}
          </span>
        ) : null}
      </TableCell>
      <TableCell>
        <Button
          variant="ghost"
          size="sm"
          onClick={(event) => {
            event.stopPropagation();
            onOpen();
          }}
        >
          {t('audit.view')}
        </Button>
      </TableCell>
    </TableRow>
  );
}

const KIND_CLASS: Record<DiffKind, string> = {
  added: 'bg-green-50 dark:bg-green-950/40',
  removed: 'bg-red-50 dark:bg-red-950/40',
  changed: 'bg-amber-50 dark:bg-amber-950/40',
  same: '',
};

function AuditEntryDialog({ entry, onClose }: { entry: AuditEntry; onClose: () => void }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const [showUnchanged, setShowUnchanged] = useState(false);
  const rows = diffSnapshots(entry.before, entry.after);
  const visible = showUnchanged ? rows : rows.filter((row) => row.kind !== 'same');
  const unchanged = rows.length - visible.length;
  const meta: [string, string | null][] = [
    [t('audit.when'), formatters.dateTime(entry.createdAt)],
    [t('audit.actor'), `${t(`enums:audit_actor_type.${entry.actorType}`)} ${entry.actorId ?? ''}`],
    [t('audit.impersonator'), entry.impersonatorId],
    [t('audit.ip'), entry.ip],
    [t('audit.user_agent'), entry.userAgent],
    [t('audit.request_id'), entry.requestId],
  ];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="font-mono">{entry.action}</DialogTitle>
          <DialogDescription>
            {entry.entityType}
            {entry.entityId ? ` · ${entry.entityId}` : ''}
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {meta
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="break-all font-mono text-xs">{value}</dd>
              </div>
            ))}
        </dl>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium">{t('audit.changes')}</h3>
          {unchanged > 0 || showUnchanged ? (
            <Button variant="ghost" size="sm" onClick={() => setShowUnchanged((v) => !v)}>
              {showUnchanged
                ? t('audit.hide_unchanged')
                : t('audit.show_unchanged', { count: unchanged })}
            </Button>
          ) : null}
        </div>
        {visible.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('audit.no_changes')}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('audit.field')}</TableHead>
                <TableHead>{t('audit.before')}</TableHead>
                <TableHead>{t('audit.after')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((row) => (
                <TableRow key={row.path} className={KIND_CLASS[row.kind]}>
                  <TableCell className="font-mono text-xs">{row.path}</TableCell>
                  <TableCell className="break-all font-mono text-xs">
                    {row.before ?? <span className="text-muted-foreground">—</span>}
                  </TableCell>
                  <TableCell className="break-all font-mono text-xs">
                    {row.after ?? <span className="text-muted-foreground">—</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </DialogContent>
    </Dialog>
  );
}
