/**
 * Routine tasks (spec §12.7): a task type run on a schedule chosen by the tenant. Create, edit,
 * enable, delete and "run now".
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { CreateScheduledTaskBody } from '@mjolnir/schemas';

import { useConfirm } from '@/components/confirm-dialog';
import { ErrorAlert, Field, SubmitButton } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { typeboxResolver } from '@/lib/forms';

import {
  type ScheduledTask,
  type TaskType,
  jobsApi,
  jobsKeys,
  routinesQuery,
  taskTypesQuery,
} from './api.js';
import { CronPreviewList } from './crons-tab.js';
import { ParamsEditor } from './params-editor.js';
import { parseParams } from './params.js';
import { useAuth } from '../auth/session.js';

export function RoutinesTab({ poll }: { poll: number | false }) {
  const { t } = useTranslation('jobs');
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const routines = useQuery({ ...routinesQuery(), refetchInterval: poll });
  const types = useQuery(taskTypesQuery());
  const [editing, setEditing] = useState<ScheduledTask | 'new' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();
  const manage = can('jobs.manage');
  const invalidate = () => queryClient.invalidateQueries({ queryKey: jobsKeys.routines });

  const run = useMutation({
    mutationFn: (id: string) => jobsApi.runRoutine(id),
    onSuccess: () => {
      setNotice(t('routine.run_queued'));
      void queryClient.invalidateQueries({ queryKey: jobsKeys.all });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => jobsApi.deleteRoutine(id),
    onSuccess: () => {
      setNotice(t('routine.deleted'));
      void invalidate();
    },
  });
  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      jobsApi.updateRoutine(id, { enabled }),
    onSuccess: () => {
      setNotice(t('routine.updated'));
      void invalidate();
    },
  });

  async function onDelete(routine: ScheduledTask) {
    const ok = await confirm({
      title: t('routine.delete'),
      description: t('routine.delete_confirm', { name: routine.name }),
      confirmLabel: t('routine.delete'),
    });
    if (ok) remove.mutate(routine.id);
  }

  const schedulable = (types.data ?? []).filter((type) => type.schedulable);
  const rows = routines.data?.items ?? [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{t('routine.limit_hint')}</p>
        {manage ? (
          <Button onClick={() => setEditing('new')} disabled={schedulable.length === 0}>
            <Plus />
            {t('routine.new')}
          </Button>
        ) : null}
      </div>
      <ErrorAlert error={routines.error ?? run.error ?? remove.error ?? toggle.error} />
      {notice ? (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}
      {routines.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('routine.empty')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('routine.name')}</TableHead>
              <TableHead>{t('routine.schedule')}</TableHead>
              <TableHead>{t('routine.next_run')}</TableHead>
              <TableHead>{t('routine.last_run')}</TableHead>
              <TableHead>{t('routine.enabled')}</TableHead>
              <TableHead className="text-right" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((routine) => (
              <RoutineRow
                key={routine.id}
                routine={routine}
                manage={manage}
                busy={run.isPending || remove.isPending || toggle.isPending}
                onEdit={() => setEditing(routine)}
                onDelete={() => void onDelete(routine)}
                onRun={() => run.mutate(routine.id)}
                onToggle={(enabled) => toggle.mutate({ id: routine.id, enabled })}
              />
            ))}
          </TableBody>
        </Table>
      )}
      {editing ? (
        <RoutineDialog
          routine={editing === 'new' ? null : editing}
          types={schedulable}
          onClose={() => setEditing(null)}
          onSaved={(created) => {
            setEditing(null);
            setNotice(created ? t('routine.created') : t('routine.updated'));
            void invalidate();
          }}
        />
      ) : null}
      {dialog}
    </div>
  );
}

function RoutineRow({
  routine,
  manage,
  busy,
  onEdit,
  onDelete,
  onRun,
  onToggle,
}: {
  routine: ScheduledTask;
  manage: boolean;
  busy: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onRun: () => void;
  onToggle: (enabled: boolean) => void;
}) {
  const { t } = useTranslation('jobs');
  const formatters = useFormatters();
  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{routine.name}</div>
        <div className="text-xs text-muted-foreground">{routine.taskKey}</div>
      </TableCell>
      <TableCell>
        <code className="text-sm">{routine.schedule}</code>
        <div className="text-xs text-muted-foreground">{routine.timezone}</div>
      </TableCell>
      <TableCell title={formatters.dateTime(routine.nextRunAt)}>
        {routine.nextRunAt ? formatters.ago(routine.nextRunAt) : '—'}
      </TableCell>
      <TableCell title={formatters.dateTime(routine.lastRunAt)}>
        {routine.lastRunAt ? formatters.ago(routine.lastRunAt) : '—'}
        {routine.lastStatus ? (
          <Badge variant="outline" className="ml-2">
            {t(`enums:task_status.${routine.lastStatus}`)}
          </Badge>
        ) : null}
      </TableCell>
      <TableCell>
        <Checkbox
          checked={routine.enabled}
          disabled={!manage || busy}
          onCheckedChange={(value) => onToggle(value === true)}
          aria-label={t('routine.enabled')}
        />
      </TableCell>
      <TableCell className="text-right">
        {manage ? (
          <div className="flex justify-end gap-1">
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={onRun}
              title={t('routine.run_now')}
            >
              <Play />
              <span className="sr-only">{t('routine.run_now')}</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={onEdit} title={t('routine.edit')}>
              <Pencil />
              <span className="sr-only">{t('routine.edit')}</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={onDelete}
              title={t('routine.delete')}
            >
              <Trash2 />
              <span className="sr-only">{t('routine.delete')}</span>
            </Button>
          </div>
        ) : null}
      </TableCell>
    </TableRow>
  );
}

interface RoutineForm {
  name: string;
  taskKey: string;
  schedule: string;
  timezone: string;
  enabled: boolean;
}

function RoutineDialog({
  routine,
  types,
  onClose,
  onSaved,
}: {
  routine: ScheduledTask | null;
  types: TaskType[];
  onClose: () => void;
  onSaved: (created: boolean) => void;
}) {
  const { t } = useTranslation('jobs');
  const form = useForm<RoutineForm>({
    defaultValues: {
      name: routine?.name ?? '',
      taskKey: routine?.taskKey ?? types[0]?.key ?? '',
      schedule: routine?.schedule ?? '0 6 * * 1',
      timezone: routine?.timezone ?? '',
      enabled: routine?.enabled ?? true,
    },
    resolver: typeboxResolver(CreateScheduledTaskBody),
  });
  const [params, setParams] = useState(
    routine?.params ? JSON.stringify(routine.params, null, 2) : '{}',
  );
  const [paramsError, setParamsError] = useState<string | null>(null);
  const taskKey = form.watch('taskKey');
  const schedule = form.watch('schedule');
  const timezone = form.watch('timezone');
  const enabled = form.watch('enabled');
  const type = types.find((candidate) => candidate.key === taskKey);

  const save = useMutation({
    mutationFn: (body: CreateScheduledTaskBody) =>
      routine ? jobsApi.updateRoutine(routine.id, body) : jobsApi.createRoutine(body),
    onSuccess: () => onSaved(routine === null),
  });

  const submit = form.handleSubmit((values) => {
    const parsed = parseParams(params);
    if (!parsed.ok) {
      setParamsError(t('task.params_invalid'));
      return;
    }
    setParamsError(null);
    save.mutate({
      name: values.name.trim(),
      taskKey: values.taskKey,
      schedule: values.schedule.trim(),
      enabled: values.enabled,
      params: parsed.value,
      ...(values.timezone.trim() ? { timezone: values.timezone.trim() } : {}),
    });
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={(event) => void submit(event)}>
          <DialogHeader>
            <DialogTitle>{routine ? t('routine.edit') : t('routine.new')}</DialogTitle>
            {type ? (
              <DialogDescription>
                {t(`tasks.${type.key}.description`, { defaultValue: '' })}
              </DialogDescription>
            ) : null}
          </DialogHeader>
          <div className="space-y-4 py-4">
            <ErrorAlert error={save.error} />
            <Field label={t('routine.name')} error={form.formState.errors.name?.message}>
              {(props) => <Input {...props} {...form.register('name')} />}
            </Field>
            <Field label={t('routine.task_type')} error={form.formState.errors.taskKey?.message}>
              {(props) => (
                <select
                  {...props}
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  {...form.register('taskKey')}
                  disabled={routine !== null}
                >
                  {types.map((candidate) => (
                    <option key={candidate.key} value={candidate.key}>
                      {candidate.key}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label={t('routine.params')} error={paramsError ?? undefined}>
              {(props) => (
                <ParamsEditor
                  {...props}
                  schema={type?.paramsSchema}
                  value={params}
                  onChange={setParams}
                />
              )}
            </Field>
            <Field
              label={t('routine.schedule')}
              hint={t('cron.expression_help')}
              error={form.formState.errors.schedule?.message}
            >
              {(props) => <Input {...props} {...form.register('schedule')} />}
            </Field>
            <Field label={t('routine.timezone')} error={form.formState.errors.timezone?.message}>
              {(props) => <Input {...props} {...form.register('timezone')} />}
            </Field>
            <CronPreviewList schedule={schedule} timezone={timezone.trim() || undefined} />
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={enabled}
                onCheckedChange={(value) => form.setValue('enabled', value === true)}
              />
              {t('routine.enabled')}
            </label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:actions.cancel')}
            </Button>
            <SubmitButton busy={save.isPending}>{t('common:actions.save')}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
