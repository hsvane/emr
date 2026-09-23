/**
 * Tasks (spec §12.7): one-off runs of a task type. Filters by status and type, "run a task"
 * dialog, cancel while queued or running, result download and a details dialog.
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Eye, Play, XCircle } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorAlert, Field, SubmitButton } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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

import {
  TASK_STATUSES,
  type Task,
  type TaskFilters,
  type TaskStatus,
  type TaskType,
  jobsApi,
  jobsKeys,
  taskTypesQuery,
  tasksQuery,
} from './api.js';
import { ParamsEditor } from './params-editor.js';
import { parseParams } from './params.js';
import { useAuth } from '../auth/session.js';

const STATUS_VARIANT: Record<TaskStatus, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  queued: 'secondary',
  running: 'outline',
  succeeded: 'default',
  failed: 'destructive',
  cancelled: 'secondary',
};

const SELECT_CLASS = 'h-9 rounded-md border bg-background px-2 text-sm';

export function TasksTab({ poll }: { poll: number | false }) {
  const { t } = useTranslation('jobs');
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<TaskFilters>({});
  const [running, setRunning] = useState(false);
  const [details, setDetails] = useState<Task | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const types = useQuery(taskTypesQuery());
  const tasks = useInfiniteQuery({ ...tasksQuery(filters), refetchInterval: poll });
  const manage = can('jobs.manage');

  const cancel = useMutation({
    mutationFn: (id: string) => jobsApi.cancelTask(id),
    onSuccess: () => {
      setNotice(t('task.cancelled'));
      void queryClient.invalidateQueries({ queryKey: jobsKeys.all });
    },
  });
  const download = useMutation({
    mutationFn: (id: string) => jobsApi.taskResult(id),
    onSuccess: (file) => {
      window.open(file.url, '_blank', 'noopener');
    },
  });

  // Task types the principal may run: `jobs.read` plus the type's own permission (§12.7).
  const runnable = (types.data ?? []).filter((type) => can(type.permission));
  const rows = tasks.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs text-muted-foreground">
          {t('task.filter_status')}
          <select
            className={SELECT_CLASS}
            value={filters.status ?? ''}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                ...(event.target.value
                  ? { status: event.target.value as TaskStatus }
                  : { status: undefined }),
              }))
            }
          >
            <option value="">—</option>
            {TASK_STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(`enums:task_status.${status}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          {t('task.filter_type')}
          <select
            className={SELECT_CLASS}
            value={filters.taskKey ?? ''}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                ...(event.target.value ? { taskKey: event.target.value } : { taskKey: undefined }),
              }))
            }
          >
            <option value="">—</option>
            {(types.data ?? []).map((type) => (
              <option key={type.key} value={type.key}>
                {type.key}
              </option>
            ))}
          </select>
        </label>
        <div className="grow" />
        <Button onClick={() => setRunning(true)} disabled={runnable.length === 0}>
          <Play />
          {t('task.run')}
        </Button>
      </div>
      <ErrorAlert error={tasks.error ?? cancel.error ?? download.error} />
      {notice ? (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}
      {tasks.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('task.empty')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('task.name')}</TableHead>
              <TableHead>{t('task.status')}</TableHead>
              <TableHead>{t('task.origin')}</TableHead>
              <TableHead>{t('task.progress')}</TableHead>
              <TableHead>{t('task.queued_at')}</TableHead>
              <TableHead>{t('task.finished_at')}</TableHead>
              <TableHead className="text-right" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                manage={manage}
                busy={cancel.isPending || download.isPending}
                onDetails={() => setDetails(task)}
                onCancel={() => cancel.mutate(task.id)}
                onDownload={() => download.mutate(task.id)}
              />
            ))}
          </TableBody>
        </Table>
      )}
      {tasks.hasNextPage ? (
        <Button
          variant="outline"
          size="sm"
          disabled={tasks.isFetchingNextPage}
          onClick={() => void tasks.fetchNextPage()}
        >
          {t('common:actions.load_more')}
        </Button>
      ) : null}
      {running ? (
        <RunTaskDialog
          types={runnable}
          onClose={() => setRunning(false)}
          onQueued={() => {
            setRunning(false);
            setNotice(t('task.run_queued'));
            void queryClient.invalidateQueries({ queryKey: jobsKeys.all });
          }}
        />
      ) : null}
      {details ? <TaskDetailsDialog task={details} onClose={() => setDetails(null)} /> : null}
    </div>
  );
}

function TaskRow({
  task,
  manage,
  busy,
  onDetails,
  onCancel,
  onDownload,
}: {
  task: Task;
  manage: boolean;
  busy: boolean;
  onDetails: () => void;
  onCancel: () => void;
  onDownload: () => void;
}) {
  const { t } = useTranslation('jobs');
  const formatters = useFormatters();
  const cancellable = manage && (task.status === 'queued' || task.status === 'running');
  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{task.name}</div>
        <div className="text-xs text-muted-foreground">{task.taskKey}</div>
      </TableCell>
      <TableCell>
        <Badge variant={STATUS_VARIANT[task.status]}>{t(`enums:task_status.${task.status}`)}</Badge>
      </TableCell>
      <TableCell>{t(`enums:task_origin.${task.origin}`)}</TableCell>
      <TableCell>
        {task.status === 'running' || task.progress > 0 ? (
          <div className="min-w-24">
            <div className="h-1.5 w-full rounded bg-muted">
              <div className="h-1.5 rounded bg-primary" style={{ width: `${task.progress}%` }} />
            </div>
            <div className="text-xs text-muted-foreground">
              {task.progress}%{task.progressMessage ? ` · ${task.progressMessage}` : ''}
            </div>
          </div>
        ) : (
          '—'
        )}
      </TableCell>
      <TableCell title={formatters.dateTime(task.queuedAt)}>
        {formatters.ago(task.queuedAt)}
      </TableCell>
      <TableCell title={formatters.dateTime(task.finishedAt)}>
        {task.finishedAt ? formatters.ago(task.finishedAt) : '—'}
      </TableCell>
      <TableCell className="text-right">
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={onDetails} title={t('task.details')}>
            <Eye />
            <span className="sr-only">{t('task.details')}</span>
          </Button>
          {task.resultFileId ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={onDownload}
              title={t('task.download')}
            >
              <Download />
              <span className="sr-only">{t('task.download')}</span>
            </Button>
          ) : null}
          {cancellable ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={onCancel}
              title={t('task.cancel')}
            >
              <XCircle />
              <span className="sr-only">{t('task.cancel')}</span>
            </Button>
          ) : null}
        </div>
      </TableCell>
    </TableRow>
  );
}

function RunTaskDialog({
  types,
  onClose,
  onQueued,
}: {
  types: TaskType[];
  onClose: () => void;
  onQueued: () => void;
}) {
  const { t } = useTranslation('jobs');
  const [taskKey, setTaskKey] = useState(types[0]?.key ?? '');
  const [name, setName] = useState('');
  const [params, setParams] = useState('{}');
  const [paramsError, setParamsError] = useState<string | null>(null);
  const type = types.find((candidate) => candidate.key === taskKey);
  const run = useMutation({ mutationFn: jobsApi.runTask, onSuccess: onQueued });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = parseParams(params);
    if (!parsed.ok) {
      setParamsError(t('task.params_invalid'));
      return;
    }
    setParamsError(null);
    run.mutate({
      taskKey,
      params: parsed.value,
      ...(name.trim() ? { name: name.trim() } : {}),
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>
              {type ? t('task.run_title', { key: type.key }) : t('task.run')}
            </DialogTitle>
            <DialogDescription>
              {type ? t(`tasks.${type.key}.description`, { defaultValue: '' }) : t('task.no_types')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <ErrorAlert error={run.error} />
            <Field label={t('task.type')}>
              {(props) => (
                <select
                  {...props}
                  className={`${SELECT_CLASS} w-full`}
                  value={taskKey}
                  onChange={(event) => setTaskKey(event.target.value)}
                >
                  {types.map((candidate) => (
                    <option key={candidate.key} value={candidate.key}>
                      {candidate.key}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            {type ? (
              <Badge variant={type.sideEffects ? 'destructive' : 'secondary'}>
                {type.sideEffects ? t('task.side_effects') : t('task.read_only')}
              </Badge>
            ) : null}
            <Field label={t('task.name')}>
              {(props) => (
                <Input {...props} value={name} onChange={(event) => setName(event.target.value)} />
              )}
            </Field>
            <Field label={t('task.params')} error={paramsError ?? undefined}>
              {(props) => (
                <ParamsEditor
                  {...props}
                  schema={type?.paramsSchema}
                  value={params}
                  onChange={setParams}
                />
              )}
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:actions.cancel')}
            </Button>
            <SubmitButton busy={run.isPending} disabled={!type}>
              {t('task.run')}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TaskDetailsDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const { t } = useTranslation('jobs');
  const formatters = useFormatters();
  const rows: Array<[string, React.ReactNode]> = [
    [t('task.type'), task.taskKey],
    [t('task.status'), t(`enums:task_status.${task.status}`)],
    [t('task.origin'), t(`enums:task_origin.${task.origin}`)],
    [t('task.requested_by'), task.requestedBy ?? '—'],
    [t('task.queued_at'), formatters.dateTime(task.queuedAt)],
    [t('task.started_at'), task.startedAt ? formatters.dateTime(task.startedAt) : '—'],
    [t('task.finished_at'), task.finishedAt ? formatters.dateTime(task.finishedAt) : '—'],
    [
      t('task.progress'),
      `${task.progress}%${task.progressMessage ? ` · ${task.progressMessage}` : ''}`,
    ],
  ];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{task.name}</DialogTitle>
          <DialogDescription>{t('task.details')}</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <div className="space-y-2">
          <h4 className="text-sm font-medium">{t('task.params')}</h4>
          <pre className="max-h-40 overflow-auto rounded bg-muted p-2 text-xs">
            {JSON.stringify(task.params, null, 2)}
          </pre>
        </div>
        {task.error ? (
          <Alert variant="destructive">
            <AlertDescription>
              <span className="font-medium">{t('task.error')}: </span>
              {task.error}
            </AlertDescription>
          </Alert>
        ) : null}
        {task.result !== null && task.result !== undefined ? (
          <div className="space-y-2">
            <h4 className="text-sm font-medium">{t('task.result')}</h4>
            <pre className="max-h-40 overflow-auto rounded bg-muted p-2 text-xs">
              {JSON.stringify(task.result, null, 2)}
            </pre>
          </div>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common:actions.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
