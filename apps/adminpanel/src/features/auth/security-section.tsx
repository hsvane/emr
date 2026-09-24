/** MFA methods, recovery codes and active sessions of the current user (spec §9.3, §9.1). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useConfirm } from '@/components/confirm-dialog';
import { ErrorAlert } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { describeUserAgent } from '@/lib/user-agent';

import { authApi, authKeys, mfaMethodsQuery, sessionsQuery } from './api.js';
import { EnrolMethodForm } from './enrol-method.js';
import { RecoveryCodes } from './recovery-codes.js';
import { useAuth } from './session.js';
import { useStepUp } from './step-up.js';

export function SecuritySection() {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <MfaMethodsCard />
      <SessionsCard />
    </div>
  );
}

function MfaMethodsCard() {
  const { t } = useTranslation();
  const { me } = useAuth();
  const { run } = useStepUp();
  const { confirm, dialog } = useConfirm();
  const queryClient = useQueryClient();
  const formatters = useFormatters();
  const methods = useQuery(mfaMethodsQuery());
  const [adding, setAdding] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: authKeys.mfaMethods }),
      queryClient.invalidateQueries({ queryKey: authKeys.me }),
    ]);
  const remove = useMutation({
    mutationFn: (id: string) => run(() => authApi.removeMethod(id)),
    onSuccess: invalidate,
  });
  const regenerate = useMutation({
    mutationFn: () => run(() => authApi.regenerateRecoveryCodes()),
    onSuccess: async (result) => {
      await invalidate();
      setCodes(result.codes);
    },
  });

  const verified = (methods.data ?? []).filter((m) => m.verifiedAt !== null);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('security.mfa')}</CardTitle>
        <CardDescription>{t(`security.policy.${me.mfa.policy}`)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ErrorAlert error={methods.error ?? remove.error ?? regenerate.error} />
        {methods.isPending ? (
          <Skeleton className="h-16 w-full" />
        ) : verified.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('security.no_methods')}</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {verified.map((method) => (
              <li key={method.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{t(`auth:mfa.types.${method.type}`)}</span>
                    {method.isPrimary ? (
                      <Badge variant="secondary">{t('security.primary')}</Badge>
                    ) : null}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {method.destination ?? ''}
                    {method.destination ? ' · ' : ''}
                    {t('security.added_on', { date: formatters.date(method.createdAt) })}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('security.remove_method')}
                  disabled={remove.isPending}
                  onClick={() =>
                    void confirm({
                      title: t('security.remove_method_title'),
                      description: t('security.remove_method_confirm'),
                      confirmLabel: t('security.remove_method'),
                    }).then((ok) => ok && remove.mutate(method.id))
                  }
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Plus />
            {t('security.add_method')}
          </Button>
          {verified.length > 0 ? (
            <Button
              variant="outline"
              size="sm"
              disabled={regenerate.isPending}
              onClick={() => regenerate.mutate()}
            >
              <KeyRound />
              {me.mfa.hasRecoveryCodes
                ? t('security.regenerate_codes')
                : t('security.generate_codes')}
            </Button>
          ) : null}
        </div>
        {codes ? <RecoveryCodes codes={codes} /> : null}
      </CardContent>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('auth:enrol.title')}</DialogTitle>
            <DialogDescription>{t('auth:enrol.description')}</DialogDescription>
          </DialogHeader>
          {adding ? (
            <EnrolMethodForm onDone={() => setAdding(false)} onCancel={() => setAdding(false)} />
          ) : null}
        </DialogContent>
      </Dialog>
      {dialog}
    </Card>
  );
}

function SessionsCard() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const formatters = useFormatters();
  const sessions = useQuery(sessionsQuery());
  const revoke = useMutation({
    mutationFn: (id: string) => authApi.revokeSession(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: authKeys.sessions }),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('security.sessions')}</CardTitle>
        <CardDescription>{t('security.sessions_description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ErrorAlert error={sessions.error ?? revoke.error} />
        {sessions.isPending ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('security.session_device')}</TableHead>
                <TableHead>{t('security.session_last_seen')}</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(sessions.data ?? []).map((session) => (
                <TableRow key={session.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span className="max-w-[16rem] truncate" title={session.userAgent ?? ''}>
                        {describeUserAgent(session.userAgent) ??
                          session.userAgent ??
                          t('state.unknown')}
                      </span>
                      {session.current ? (
                        <Badge variant="secondary">{t('security.session_current')}</Badge>
                      ) : null}
                    </div>
                    <div className="text-xs text-muted-foreground">{session.ip ?? ''}</div>
                  </TableCell>
                  <TableCell title={formatters.dateTime(session.lastSeenAt)}>
                    {formatters.ago(session.lastSeenAt)}
                  </TableCell>
                  <TableCell>
                    {session.current ? null : (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={revoke.isPending}
                        onClick={() => revoke.mutate(session.id)}
                      >
                        {t('security.session_revoke')}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
