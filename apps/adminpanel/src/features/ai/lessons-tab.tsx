/**
 * AI › Lessons (spec §11.7): the corrections that shape the next prompts. A lesson born from a
 * failure or from negative feedback arrives disabled on purpose — someone reads it here and turns
 * it on — so the list leads with that switch and keeps the editor one click away.
 */
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { AI_TASK_KEYS, type AiLessonTrigger, type CreateAiLessonBody } from '@mjolnir/schemas';

import { useConfirm } from '@/components/confirm-dialog';
import { ErrorAlert, Field, SubmitButton } from '@/components/form';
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
import { Input, Textarea } from '@/components/ui/input';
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

import { aiApi, aiKeys, lessonsQuery, type AiLesson, type LessonFilters } from './api.js';

const SELECT_CLASS = 'h-9 rounded-md border bg-background px-2 text-sm';

const TRIGGER_VARIANT: Record<AiLessonTrigger, 'default' | 'secondary' | 'destructive'> = {
  failure: 'destructive',
  feedback: 'secondary',
  manual: 'default',
};

export function LessonsTab() {
  const { t } = useTranslation('ai');
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const [filters, setFilters] = useState<LessonFilters>({});
  const [editing, setEditing] = useState<AiLesson | 'new' | null>(null);
  const lessons = useInfiniteQuery(lessonsQuery(filters));
  const rows = lessons.data?.pages.flatMap((page) => page.items) ?? [];

  const invalidate = () => queryClient.invalidateQueries({ queryKey: aiKeys.all });

  const toggle = useMutation({
    mutationFn: (lesson: AiLesson) => aiApi.updateLesson(lesson.id, { enabled: !lesson.enabled }),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => aiApi.deleteLesson(id),
    onSuccess: invalidate,
  });

  async function onRemove(lesson: AiLesson) {
    const confirmed = await confirm({
      title: t('lessons.delete_title'),
      description: lesson.summary,
    });
    if (confirmed) remove.mutate(lesson.id);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs text-muted-foreground">
          {t('lessons.filter_enabled')}
          <select
            className={SELECT_CLASS}
            value={filters.enabled === undefined ? '' : String(filters.enabled)}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                enabled: event.target.value ? event.target.value === 'true' : undefined,
              }))
            }
          >
            <option value="">—</option>
            <option value="true">{t('lessons.enabled_on')}</option>
            <option value="false">{t('lessons.enabled_off')}</option>
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          {t('lessons.filter_task')}
          <select
            className={SELECT_CLASS}
            value={filters.taskKey ?? ''}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                taskKey: event.target.value ? event.target.value : undefined,
              }))
            }
          >
            <option value="">—</option>
            {AI_TASK_KEYS.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </label>
        <div className="grow" />
        <Button onClick={() => setEditing('new')}>
          <Plus />
          {t('lessons.create')}
        </Button>
      </div>
      <ErrorAlert error={lessons.error ?? toggle.error ?? remove.error} />
      {lessons.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('lessons.empty')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('lessons.summary')}</TableHead>
              <TableHead>{t('lessons.task')}</TableHead>
              <TableHead>{t('lessons.trigger')}</TableHead>
              <TableHead>{t('lessons.enabled')}</TableHead>
              <TableHead>{t('lessons.updated_at')}</TableHead>
              <TableHead className="text-right" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((lesson) => (
              <LessonRow
                key={lesson.id}
                lesson={lesson}
                busy={toggle.isPending || remove.isPending}
                onToggle={() => toggle.mutate(lesson)}
                onEdit={() => setEditing(lesson)}
                onRemove={() => void onRemove(lesson)}
              />
            ))}
          </TableBody>
        </Table>
      )}
      {lessons.hasNextPage ? (
        <Button
          variant="outline"
          size="sm"
          disabled={lessons.isFetchingNextPage}
          onClick={() => void lessons.fetchNextPage()}
        >
          {t('common:actions.load_more')}
        </Button>
      ) : null}
      {editing ? (
        <LessonDialog
          lesson={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void invalidate();
          }}
        />
      ) : null}
      {dialog}
    </div>
  );
}

function LessonRow({
  lesson,
  busy,
  onToggle,
  onEdit,
  onRemove,
}: {
  lesson: AiLesson;
  busy: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation('ai');
  const formatters = useFormatters();
  return (
    <TableRow>
      <TableCell className="max-w-sm">
        <div className="font-medium">{lesson.summary}</div>
        <div className="truncate text-xs text-muted-foreground">{lesson.instruction}</div>
      </TableCell>
      <TableCell>{lesson.taskKey ?? t('lessons.task_all')}</TableCell>
      <TableCell>
        <Badge variant={TRIGGER_VARIANT[lesson.trigger]}>
          {t(`enums:ai_lesson_trigger.${lesson.trigger}`)}
        </Badge>
      </TableCell>
      <TableCell>
        <Checkbox
          checked={lesson.enabled}
          disabled={busy}
          onCheckedChange={onToggle}
          aria-label={t('lessons.enabled')}
        />
      </TableCell>
      <TableCell title={formatters.dateTime(lesson.updatedAt)}>
        {formatters.ago(lesson.updatedAt)}
      </TableCell>
      <TableCell className="text-right">
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={onEdit} title={t('lessons.edit')}>
            <Pencil />
            <span className="sr-only">{t('lessons.edit')}</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={onRemove}
            title={t('lessons.delete')}
          >
            <Trash2 />
            <span className="sr-only">{t('lessons.delete')}</span>
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

function LessonDialog({
  lesson,
  onClose,
  onSaved,
}: {
  lesson: AiLesson | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('ai');
  const [taskKey, setTaskKey] = useState(lesson?.taskKey ?? '');
  const [summary, setSummary] = useState(lesson?.summary ?? '');
  const [instruction, setInstruction] = useState(lesson?.instruction ?? '');
  const [enabled, setEnabled] = useState(lesson?.enabled ?? true);

  const save = useMutation({
    mutationFn: (body: CreateAiLessonBody) =>
      lesson ? aiApi.updateLesson(lesson.id, body) : aiApi.createLesson(body),
    onSuccess: onSaved,
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate({
      taskKey: taskKey || null,
      summary: summary.trim(),
      instruction: instruction.trim(),
      enabled,
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{lesson ? t('lessons.edit') : t('lessons.create')}</DialogTitle>
            <DialogDescription>{t('lessons.form_help')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <ErrorAlert error={save.error} />
            <Field label={t('lessons.task')}>
              {(props) => (
                <select
                  {...props}
                  className={`${SELECT_CLASS} w-full`}
                  value={taskKey}
                  onChange={(event) => setTaskKey(event.target.value)}
                >
                  <option value="">{t('lessons.task_all')}</option>
                  {AI_TASK_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {key}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label={t('lessons.summary')}>
              {(props) => (
                <Input
                  {...props}
                  required
                  maxLength={500}
                  value={summary}
                  onChange={(event) => setSummary(event.target.value)}
                />
              )}
            </Field>
            <Field label={t('lessons.instruction')} hint={t('lessons.instruction_help')}>
              {(props) => (
                <Textarea
                  {...props}
                  required
                  rows={5}
                  maxLength={10_000}
                  value={instruction}
                  onChange={(event) => setInstruction(event.target.value)}
                />
              )}
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={enabled}
                onCheckedChange={(checked) => setEnabled(checked === true)}
              />
              {t('lessons.enabled')}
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
