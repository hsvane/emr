/** Active sessions of one user, for administrators (spec §11.1): one row per device. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { ErrorAlert } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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

import { userKeys, userSessionsQuery, usersApi } from './api.js';

export function UserSessions({ userId }: { userId: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const formatters = useFormatters();
  const sessions = useQuery(userSessionsQuery(userId));
  const revoke = useMutation({
    mutationFn: (sessionId: string) => usersApi.revokeSession(userId, sessionId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: userKeys.sessions(userId) }),
  });

  if (sessions.isPending) return <Skeleton className="h-16 w-full" />;
  const rows = sessions.data ?? [];
  return (
    <div className="space-y-2">
      <ErrorAlert error={sessions.error ?? revoke.error} />
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('users.no_sessions')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('security.session_device')}</TableHead>
              <TableHead>{t('users.session_signed_in')}</TableHead>
              <TableHead>{t('security.session_last_seen')}</TableHead>
              <TableHead className="w-0" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((session) => (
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
                <TableCell>{formatters.dateTime(session.createdAt)}</TableCell>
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
    </div>
  );
}
