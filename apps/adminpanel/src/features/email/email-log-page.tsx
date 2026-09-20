/**
 * Outgoing email log (spec §11.6): every message the tenant sent with its delivery status, plus
 * the "send test email" action that verifies the tenant's own SMTP settings.
 */
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { TestEmailBody } from '@mjolnir/schemas';

import { ErrorAlert, Field, PageHeader, SubmitButton } from '@/components/form';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { typeboxResolver } from '@/lib/forms';
import { useDebounced } from '@/lib/use-debounced';

import {
  EMAIL_STATUSES,
  type EmailLogEntry,
  type EmailLogFilters,
  type EmailStatus,
  emailApi,
  emailKeys,
  emailLogQuery,
} from './api.js';
import { useAuth } from '../auth/session.js';
import { StepUpCancelled, useStepUp } from '../auth/step-up.js';

const STATUS_VARIANT: Record<EmailStatus, 'default' | 'secondary' | 'destructive'> = {
  queued: 'secondary',
  sent: 'default',
  failed: 'destructive',
};

export function EmailLogPage() {
  const { t } = useTranslation();
  const { me } = useAuth();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<EmailStatus | ''>('');
  const [template, setTemplate] = useState('');
  const debouncedQ = useDebounced(q.trim());
  const debouncedTemplate = useDebounced(template.trim());
  const filters: EmailLogFilters = {
    q: debouncedQ || undefined,
    status: status || undefined,
    template: debouncedTemplate || undefined,
  };
  const log = useInfiniteQuery(emailLogQuery(filters));
  const [testing, setTesting] = useState(false);
  const rows = log.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('email.title')}
        description={t('email.description')}
        actions={
          <Button onClick={() => setTesting(true)}>
            <Send />
            {t('email.send_test')}
          </Button>
        }
      />
      <ErrorAlert error={log.error} />
      <div className="flex flex-wrap gap-2">
        <Input
          className="max-w-xs"
          placeholder={t('email.search_placeholder')}
          value={q}
          onChange={(event) => setQ(event.target.value)}
          aria-label={t('actions.search')}
        />
        <select
          className="h-9 rounded-md border bg-background px-2 text-sm"
          value={status}
          onChange={(event) => setStatus(event.target.value as EmailStatus | '')}
          aria-label={t('email.status')}
        >
          <option value="">{t('email.any_status')}</option>
          {EMAIL_STATUSES.map((value) => (
            <option key={value} value={value}>
              {t(`enums:email_status.${value}`)}
            </option>
          ))}
        </select>
        <Input
          className="max-w-[12rem]"
          placeholder={t('email.template')}
          value={template}
          onChange={(event) => setTemplate(event.target.value)}
          aria-label={t('email.template')}
        />
      </div>
      {log.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('state.empty')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('email.to')}</TableHead>
              <TableHead>{t('email.subject')}</TableHead>
              <TableHead>{t('email.template')}</TableHead>
              <TableHead>{t('email.status')}</TableHead>
              <TableHead>{t('email.sent_at')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((entry) => (
              <EmailRow key={entry.id} entry={entry} />
            ))}
          </TableBody>
        </Table>
      )}
      {log.hasNextPage ? (
        <Button
          variant="outline"
          disabled={log.isFetchingNextPage}
          onClick={() => void log.fetchNextPage()}
        >
          {t('actions.load_more')}
        </Button>
      ) : null}
      {testing ? (
        <TestEmailDialog defaultTo={me.user?.email ?? ''} onClose={() => setTesting(false)} />
      ) : null}
    </div>
  );
}

function EmailRow({ entry }: { entry: EmailLogEntry }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const when = entry.sentAt ?? entry.createdAt;
  return (
    <TableRow>
      <TableCell className="max-w-xs truncate font-medium" title={entry.to}>
        {entry.to}
      </TableCell>
      <TableCell className="max-w-sm truncate" title={entry.subject}>
        {entry.subject}
        {entry.error ? (
          <span className="block truncate text-xs text-destructive" title={entry.error}>
            {entry.error}
          </span>
        ) : null}
      </TableCell>
      <TableCell className="text-muted-foreground">{entry.template}</TableCell>
      <TableCell>
        <Badge variant={STATUS_VARIANT[entry.status]}>
          {t(`enums:email_status.${entry.status}`)}
        </Badge>
      </TableCell>
      <TableCell title={formatters.dateTime(when)}>{formatters.ago(when)}</TableCell>
    </TableRow>
  );
}


function TestEmailDialog({ defaultTo, onClose }: { defaultTo: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { run } = useStepUp();
  const queryClient = useQueryClient();
  const formatters = useFormatters();
  const form = useForm<TestEmailBody>({
    defaultValues: { to: defaultTo },
    resolver: typeboxResolver(TestEmailBody),
  });
  const send = useMutation({
    mutationFn: (to: string) => run(() => emailApi.sendTest(to)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: emailKeys.all }),
  });
  const result = send.data;
  const error = send.error instanceof StepUpCancelled ? null : send.error;
  const outcome = !result
    ? null
    : result.status !== 'sent'
      ? result.error === 'email_not_configured'
        ? t('errors:email_not_configured')
        : (result.error ?? t('state.unknown'))
      : result.source === 'tenant' && result.verifiedAt
        ? t('email.test_verified', { at: formatters.dateTime(result.verifiedAt) })
        : t('email.test_platform');
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={form.handleSubmit((values) => send.mutate(values.to.trim()))}>
          <DialogHeader>
            <DialogTitle>{t('email.send_test')}</DialogTitle>
            <DialogDescription>{t('email.send_test_help')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <ErrorAlert error={error} />
            {result ? (
              <Alert variant={result.status === 'sent' ? 'default' : 'destructive'}>
                <AlertTitle>
                  {result.status === 'sent' ? t('email.test_sent') : t('email.test_failed')}
                </AlertTitle>
                <AlertDescription>{outcome}</AlertDescription>
              </Alert>
            ) : null}
            <Field label={t('email.to')} error={form.formState.errors.to?.message}>
              {(props) => (
                <Input
                  {...props}
                  type="email"
                  autoComplete="email"
                  {...form.register('to')}
                />
              )}
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('actions.close')}
            </Button>
            <SubmitButton busy={send.isPending}>{t('email.send')}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
