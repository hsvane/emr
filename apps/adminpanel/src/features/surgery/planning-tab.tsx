/**
 * Surgery planning board (plan/16, wireframe "Planning"): one column per OR table for the
 * selected day plus the ready list. Cases move by drag-and-drop, by arrow buttons and by the
 * "Move to…" / "Add to…" menus (keyboard and touch); the API recomputes every time.
 */
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowDown, ArrowUp, GripVertical, MoreVertical, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorAlert } from '@/components/form';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/session';
import { FlagBadge } from '@/features/emr/status-badge';
import { useFormatters } from '@/lib/format';
import { cn } from '@/lib/utils';

import {
  planningQuery,
  useMoveCase,
  useUpdateCase,
  type PatientSummary,
  type PlanningBoard,
  type SurgeryCase,
} from './api.js';
import { clockOf, useAgeText, useCatalog } from './labels.js';
import { ProcedureDialog } from './procedure-dialog.js';

type Drag = { kind: 'case' | 'patient'; id: string } | null;
interface Target {
  caseDate: string;
  tableNo: number;
  index: number;
}

export function PlanningTab({ roundId }: { roundId: string }) {
  const board = useQuery(planningQuery(roundId));
  if (board.isPending) return <Skeleton className="h-80 w-full" />;
  if (board.isError) return <ErrorAlert error={board.error} />;
  return <Board roundId={roundId} board={board.data} />;
}

/** The minutes added to (or removed from) the standard duration of the case's procedures. */
function adjustOf(item: SurgeryCase): number {
  if (!item.durationAdjusted) return 0;
  return item.durationMinutes - item.procedures.reduce((sum, p) => sum + p.minutes, 0);
}

function Board({ roundId, board }: { roundId: string; board: PlanningBoard }) {
  const { t } = useTranslation('surgery');
  const { can } = useAuth();
  const { wall } = useFormatters();
  const editable = can('planning.manage');
  const { round } = board;
  const procedures = useCatalog('procedure', round.organizationId);
  const reasons = useCatalog('not_operated_reason', round.organizationId);
  const ageText = useAgeText();
  const move = useMoveCase(roundId);
  const update = useUpdateCase(roundId);

  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const day = pickedDay ?? (board.days.includes(today) ? today : (board.days[0] ?? ''));
  const [drag, setDrag] = useState<Drag>(null);
  const [scheduling, setScheduling] = useState<{ patient: PatientSummary; target: Target } | null>(
    null,
  );
  const [editing, setEditing] = useState<SurgeryCase | null>(null);
  const [refusing, setRefusing] = useState<SurgeryCase | null>(null);

  const tables = useMemo(
    () => Array.from({ length: round.tablesCount }, (_, i) => i + 1),
    [round.tablesCount],
  );
  const columns = useMemo(() => {
    const result = new Map<number, SurgeryCase[]>(tables.map((n) => [n, []]));
    for (const item of board.cases) {
      if (item.caseDate !== day || item.tableNo === null || item.status === 'not_operated')
        continue;
      result.get(item.tableNo)?.push(item);
    }
    for (const list of result.values()) list.sort((a, b) => a.sort - b.sort);
    return result;
  }, [board.cases, day, tables]);
  const notOperated = board.cases.filter((item) => item.status === 'not_operated');

  const dayLabel = (value: string) => wall.date(value);

  /** Move/schedule `item` to a target; a ready patient first needs its procedures. */
  const place = (item: NonNullable<Drag>, target: Target) => {
    setDrag(null);
    if (!editable) return;
    if (item.kind === 'case') {
      move.mutate({ caseId: item.id, ...target });
      return;
    }
    const patient = board.ready.find((p) => p.id === item.id);
    if (patient) setScheduling({ patient, target });
  };

  const shift = (item: SurgeryCase, delta: number) => {
    if (item.caseDate === null || item.tableNo === null) return;
    move.mutate({
      caseId: item.id,
      caseDate: item.caseDate,
      tableNo: item.tableNo,
      index: item.sort + delta,
    });
  };

  const columnDrop = (tableNo: number, event: React.DragEvent) => {
    event.preventDefault();
    if (drag) place(drag, { caseDate: day, tableNo, index: columns.get(tableNo)?.length ?? 0 });
  };

  const dropOnCase = (tableNo: number, target: SurgeryCase, event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!drag) return;
    const others = (columns.get(tableNo) ?? []).filter(
      (c) => !(drag.kind === 'case' && c.id === drag.id),
    );
    place(drag, {
      caseDate: day,
      tableNo,
      index: Math.max(
        0,
        others.findIndex((c) => c.id === target.id),
      ),
    });
  };

  const moveMenu = (item: NonNullable<Drag>) =>
    board.days.map((d) => (
      <DropdownMenuSub key={d}>
        <DropdownMenuSubTrigger>{dayLabel(d)}</DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          {tables.map((n) => (
            <DropdownMenuItem
              key={n}
              onSelect={() => place(item, { caseDate: d, tableNo: n, index: 9999 })}
            >
              {t('table', { n })}
            </DropdownMenuItem>
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    ));

  const patientLine = (p: PatientSummary) => `${p.displayName} · ${ageText(p)}`;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {t('round_summary', {
          tables: round.tablesCount,
          first: clockOf(wall.time, round.firstCaseTime),
          close: clockOf(wall.time, round.closeTime),
          turnover: round.turnoverMinutes,
        })}
      </p>
      {!editable ? (
        <Alert>
          <AlertDescription>{t('read_only')}</AlertDescription>
        </Alert>
      ) : null}
      <ErrorAlert error={move.error ?? update.error} />

      <div role="tablist" aria-label={t('surgery_day')} className="flex flex-wrap gap-1.5">
        {board.days.map((d) => (
          <button
            key={d}
            type="button"
            role="tab"
            aria-selected={d === day}
            onClick={() => setPickedDay(d)}
            onDragOver={(e) => (drag ? e.preventDefault() : undefined)}
            onDrop={(e) => {
              e.preventDefault();
              if (drag) place(drag, { caseDate: d, tableNo: 1, index: 9999 });
            }}
            className={cn(
              'min-h-11 rounded-lg border px-4 text-sm font-medium',
              d === day
                ? 'border-primary bg-primary text-primary-foreground'
                : 'bg-card hover:bg-muted',
            )}
          >
            {dayLabel(d)}
            <span className="ml-2 font-mono text-xs opacity-80">
              {board.cases.filter((c) => c.caseDate === d && c.status !== 'not_operated').length}
            </span>
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <div
          className="grid gap-3"
          style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))' }}
        >
          {tables.map((n) => {
            const list = columns.get(n) ?? [];
            const overrun = list.some((c) => c.overrun);
            const last = list[list.length - 1];
            return (
              <section
                key={n}
                aria-label={t('table', { n })}
                onDragOver={(e) => (drag ? e.preventDefault() : undefined)}
                onDrop={(e) => columnDrop(n, e)}
                className="flex min-h-40 flex-col gap-2 rounded-xl border bg-muted/40 p-2"
              >
                <header className="flex items-baseline justify-between px-1">
                  <h3 className="text-sm font-semibold">{t('table', { n })}</h3>
                  <span className="font-mono text-xs text-muted-foreground">
                    {t('column_summary', {
                      count: list.length,
                      end: clockOf(wall.time, last?.plannedEnd) || '—',
                    })}
                  </span>
                </header>
                {overrun ? (
                  <Alert variant="destructive">
                    <AlertTriangle />
                    <AlertTitle>{t('overrun_title')}</AlertTitle>
                    <AlertDescription>
                      {t('overrun_text', { close: clockOf(wall.time, round.closeTime) })}
                    </AlertDescription>
                  </Alert>
                ) : null}
                {list.length === 0 ? (
                  <p className="px-1 py-6 text-center text-sm text-muted-foreground">
                    {t('column_empty')}
                  </p>
                ) : null}
                {list.map((item, index) => {
                  const done = item.status === 'done';
                  return (
                    <Card
                      key={item.id}
                      draggable={editable && !done}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', item.id);
                        e.dataTransfer.effectAllowed = 'move';
                        setDrag({ kind: 'case', id: item.id });
                      }}
                      onDragEnd={() => setDrag(null)}
                      onDragOver={(e) => (drag ? e.preventDefault() : undefined)}
                      onDrop={(e) => dropOnCase(n, item, e)}
                      className={cn(
                        'gap-2 p-3',
                        item.overrun && 'border-destructive',
                        done && 'opacity-70',
                        drag?.id === item.id && 'opacity-40',
                      )}
                    >
                      <div className="flex items-start gap-2">
                        {editable && !done ? (
                          <GripVertical
                            className="mt-0.5 size-4 shrink-0 cursor-grab text-muted-foreground"
                            aria-hidden="true"
                          />
                        ) : null}
                        <div className="min-w-0 flex-1">
                          <div className="font-mono text-sm font-semibold">
                            {clockOf(wall.time, item.plannedStart)}–
                            {clockOf(wall.time, item.plannedEnd)}
                          </div>
                          <div className="truncate text-sm font-medium">
                            {patientLine(item.patient)}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {item.procedures.map((p) => procedures.label(p.code)).join(' + ')}
                          </div>
                        </div>
                        {editable && !done ? (
                          <div className="flex shrink-0 items-center">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-9"
                              aria-label={t('move_up')}
                              disabled={index === 0 || move.isPending}
                              onClick={() => shift(item, -1)}
                            >
                              <ArrowUp />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-9"
                              aria-label={t('move_down')}
                              disabled={index === list.length - 1 || move.isPending}
                              onClick={() => shift(item, 1)}
                            >
                              <ArrowDown />
                            </Button>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-9"
                                  aria-label={t('case_actions')}
                                >
                                  <MoreVertical />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuSub>
                                  <DropdownMenuSubTrigger>{t('move_to')}</DropdownMenuSubTrigger>
                                  <DropdownMenuSubContent>
                                    {moveMenu({ kind: 'case', id: item.id })}
                                  </DropdownMenuSubContent>
                                </DropdownMenuSub>
                                <DropdownMenuItem onSelect={() => setEditing(item)}>
                                  {t('change_procedures')}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onSelect={() =>
                                    update.mutate({
                                      id: item.id,
                                      body: { adjustMinutes: adjustOf(item) + 15 },
                                    })
                                  }
                                >
                                  {t('add_15')}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onSelect={() =>
                                    update.mutate({
                                      id: item.id,
                                      body: { adjustMinutes: adjustOf(item) - 15 },
                                    })
                                  }
                                >
                                  {t('remove_15')}
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  onSelect={() =>
                                    update.mutate({ id: item.id, body: { status: 'done' } })
                                  }
                                >
                                  {t('mark_done')}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  variant="destructive"
                                  onSelect={() => setRefusing(item)}
                                >
                                  {t('not_operated')}
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs text-muted-foreground">
                          {t('minutes', { count: item.durationMinutes })}
                        </span>
                        {item.durationAdjusted ? (
                          <Badge variant="outline">{t('adjusted')}</Badge>
                        ) : null}
                        {item.overrun ? <FlagBadge tone="overdue">{t('overrun')}</FlagBadge> : null}
                        {item.patient.outOfTown ? (
                          <FlagBadge tone="out_of_town">{t('out_of_town')}</FlagBadge>
                        ) : null}
                        {done ? <Badge>{t('done')}</Badge> : null}
                      </div>
                    </Card>
                  );
                })}
              </section>
            );
          })}
        </div>

        <aside
          aria-label={t('ready_list')}
          className="space-y-2 rounded-xl border bg-card p-3 lg:self-start"
        >
          <h3 className="text-sm font-semibold">
            {t('ready_list')}{' '}
            <span className="font-mono text-xs text-muted-foreground">{board.ready.length}</span>
          </h3>
          <p className="text-xs text-muted-foreground">{t('ready_hint')}</p>
          {board.ready.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">{t('ready_empty')}</p>
          ) : null}
          <ul className="space-y-2">
            {board.ready.map((p) => (
              <li
                key={p.id}
                draggable={editable}
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/plain', p.id);
                  e.dataTransfer.effectAllowed = 'move';
                  setDrag({ kind: 'patient', id: p.id });
                }}
                onDragEnd={() => setDrag(null)}
                className="flex items-center gap-2 rounded-lg border bg-background p-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{patientLine(p)}</div>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {p.outOfTown ? (
                      <FlagBadge tone="out_of_town">{t('out_of_town')}</FlagBadge>
                    ) : null}
                    {p.cleftDiagnosis ? (
                      <span className="font-mono text-xs text-muted-foreground">
                        {p.cleftDiagnosis.code}
                      </span>
                    ) : null}
                  </div>
                </div>
                {editable ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="sm" className="h-9">
                        <Plus />
                        {t('add_to')}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {moveMenu({ kind: 'patient', id: p.id })}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </li>
            ))}
          </ul>
        </aside>
      </div>

      {notOperated.length > 0 ? (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">{t('not_operated_list')}</h3>
          <ul className="divide-y rounded-lg border bg-card text-sm">
            {notOperated.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <span>{patientLine(item.patient)}</span>
                <span className="text-muted-foreground">
                  {item.notOperatedReason ? reasons.label(item.notOperatedReason) : ''}
                  {item.caseDate ? ` · ${wall.date(item.caseDate)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {scheduling ? (
        <ProcedureDialog
          title={t('schedule_title', { name: scheduling.patient.displayName })}
          description={t('schedule_text', {
            day: dayLabel(scheduling.target.caseDate),
            table: scheduling.target.tableNo,
          })}
          entries={procedures.choices()}
          durations={round.durations}
          initial={[]}
          busy={move.isPending}
          error={move.error}
          onClose={() => setScheduling(null)}
          onSubmit={(codes) =>
            move.mutate(
              { patientId: scheduling.patient.id, ...scheduling.target, procedures: codes },
              { onSuccess: () => setScheduling(null) },
            )
          }
        />
      ) : null}
      {editing ? (
        <ProcedureDialog
          title={t('change_procedures')}
          description={editing.patient.displayName}
          entries={procedures.choices(editing.procedures.map((p) => p.code))}
          durations={round.durations}
          initial={editing.procedures.map((p) => p.code)}
          busy={update.isPending}
          error={update.error}
          onClose={() => setEditing(null)}
          onSubmit={(codes) =>
            update.mutate(
              { id: editing.id, body: { procedures: codes.map((code) => ({ code })) } },
              { onSuccess: () => setEditing(null) },
            )
          }
        />
      ) : null}
      {refusing ? (
        <NotOperatedDialog
          item={refusing}
          reasons={reasons.choices()}
          label={reasons.label}
          busy={update.isPending}
          error={update.error}
          onClose={() => setRefusing(null)}
          onSubmit={(code) =>
            update.mutate(
              { id: refusing.id, body: { status: 'not_operated', notOperatedReason: code } },
              { onSuccess: () => setRefusing(null) },
            )
          }
        />
      ) : null}
    </div>
  );
}

function NotOperatedDialog({
  item,
  reasons,
  label,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  item: SurgeryCase;
  reasons: readonly { code: string }[];
  label: (code: string) => string;
  busy: boolean;
  error: unknown;
  onSubmit: (code: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('surgery');
  const [code, setCode] = useState('');
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('not_operated')}</DialogTitle>
          <DialogDescription>
            {t('not_operated_text', { name: item.patient.displayName })}
          </DialogDescription>
        </DialogHeader>
        <ErrorAlert error={error} />
        <Select aria-label={t('reason')} value={code} onChange={(e) => setCode(e.target.value)}>
          <option value="">{t('reason_placeholder')}</option>
          {reasons.map((reason) => (
            <option key={reason.code} value={reason.code}>
              {label(reason.code)}
            </option>
          ))}
        </Select>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button variant="destructive" disabled={!code || busy} onClick={() => onSubmit(code)}>
            {t('not_operated')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
