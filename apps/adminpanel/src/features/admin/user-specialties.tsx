/** Specialties of one user (plan/14), mounted on the user detail page. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorAlert } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/session';
import { activeEntries, catalogQuery, emrKeys, labelOf } from '@/features/emr/api';

import { adminApi, adminKeys, specialtiesQuery } from './api.js';

export function UserSpecialties({ userId }: { userId: string }) {
  const { t, i18n } = useTranslation('admin');
  const { can } = useAuth();
  const canWrite = can('users.write');
  const queryClient = useQueryClient();
  const current = useQuery(specialtiesQuery(userId));
  const catalog = useQuery(catalogQuery('specialty'));
  // `null` means untouched: the checkboxes then show the saved set.
  const [draft, setDraft] = useState<string[] | null>(null);

  const saved = current.data?.specialties ?? [];
  const value = draft ?? saved;
  const save = useMutation({
    mutationFn: (specialties: string[]) => adminApi.setSpecialties(userId, specialties),
    onSuccess: async () => {
      setDraft(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.specialties(userId) }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'members'] }),
        queryClient.invalidateQueries({ queryKey: emrKeys.me }),
      ]);
    },
  });

  const entries = activeEntries(catalog.data, saved);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('specialties.title')}</CardTitle>
        <CardDescription>{t('specialties.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ErrorAlert error={current.error ?? catalog.error ?? save.error} />
        {current.isPending || catalog.isPending ? <Skeleton className="h-20 w-full" /> : null}
        {current.data ? (
          <div className="grid gap-1 sm:grid-cols-2">
            {entries.map((entry) => {
              const id = `specialty-${entry.code}`;
              return (
                <div key={entry.id} className="flex min-h-11 items-center gap-2">
                  <Checkbox
                    id={id}
                    checked={value.includes(entry.code)}
                    disabled={!canWrite}
                    onCheckedChange={(next) =>
                      setDraft(
                        next === true
                          ? [...value, entry.code]
                          : value.filter((code) => code !== entry.code),
                      )
                    }
                  />
                  <Label htmlFor={id} className="font-normal">
                    {labelOf(entry.labels, i18n.language, entry.code)}
                  </Label>
                </div>
              );
            })}
          </div>
        ) : null}
        {save.isSuccess && draft === null ? (
          <Alert>
            <AlertDescription>{t('common.saved')}</AlertDescription>
          </Alert>
        ) : null}
        {canWrite ? (
          <Button
            className="min-h-11"
            disabled={draft === null || save.isPending}
            onClick={() => save.mutate(value)}
          >
            {t('common.save')}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
