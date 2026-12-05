/**
 * Add a patient to the screening with their QR card: scan (or type) the card, then pick a
 * registered patient or register a new one (the registration comes back here with the card).
 */
import { useMutation, useQuery } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';

import type { Round } from '@mjolnir/schemas';

import { ErrorAlert, Field } from '@/components/form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/session';
import { patientSearchQuery } from '@/features/rounds/api';

import { screeningApi } from './api';
import { unlockAudio } from './beep';
import { QrScanner } from './qr-scanner';

export function AddPatientDialog({
  round,
  initialCode,
  onClose,
}: {
  round: Round;
  initialCode: string;
  onClose: () => void;
}) {
  const { t } = useTranslation('screening');
  const { can } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState(initialCode);
  const [scanning, setScanning] = useState(false);
  const [q, setQ] = useState('');
  const search = useQuery(patientSearchQuery(useDeferredValue(q)));
  const cardCode = code.trim();

  const add = useMutation({
    mutationFn: (patientId: string) => screeningApi.arrive(round.id, patientId, cardCode),
    onSuccess: (_board, patientId) => {
      onClose();
      void navigate(`/screening/${round.id}/patients/${patientId}`);
    },
  });

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('add.title')}</DialogTitle>
          <DialogDescription>{t('add.description')}</DialogDescription>
        </DialogHeader>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold">1 · {t('add.card')}</h3>
          {scanning ? (
            <QrScanner
              onCode={(value) => {
                setCode(value);
                setScanning(false);
              }}
            />
          ) : (
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Field label={t('add.card_code')}>
                  {(props) => (
                    <Input
                      {...props}
                      className="min-h-11 font-mono"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      maxLength={64}
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                  )}
                </Field>
              </div>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => {
                  unlockAudio();
                  setScanning(true);
                }}
              >
                {t('scan.button')}
              </Button>
            </div>
          )}
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold">2 · {t('add.patient')}</h3>
          <Field label={t('add.search')}>
            {(props) => (
              <Input
                {...props}
                type="search"
                className="min-h-11"
                placeholder={t('add.search_placeholder')}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            )}
          </Field>
          <ErrorAlert error={add.error} />
          <ul className="max-h-64 divide-y overflow-y-auto rounded-md border">
            {(search.data?.items ?? []).map((patient) => (
              <li key={patient.id} className="flex items-center justify-between gap-2 px-3 py-1">
                <span className="min-w-0 truncate text-sm">
                  {patient.displayName}{' '}
                  <span className="font-mono text-xs text-muted-foreground">{patient.mrn}</span>
                </span>
                <Button
                  size="sm"
                  className="min-h-11"
                  disabled={!cardCode || add.isPending}
                  onClick={() => add.mutate(patient.id)}
                >
                  {t('add.pick')}
                </Button>
              </li>
            ))}
            {q.trim().length >= 2 && search.data?.items.length === 0 ? (
              <li className="px-3 py-2 text-sm text-muted-foreground">{t('add.no_results')}</li>
            ) : null}
          </ul>
          {!cardCode ? <p className="text-xs text-muted-foreground">{t('add.card_first')}</p> : null}
          {can('patients.write') ? (
            cardCode ? (
              <Button asChild variant="outline" className="min-h-11 w-full">
                <Link
                  to={`/patients/new?roundId=${round.id}&card=${encodeURIComponent(cardCode)}`}
                >
                  {t('add.register_new')}
                </Link>
              </Button>
            ) : (
              <Button variant="outline" className="min-h-11 w-full" disabled>
                {t('add.register_new')}
              </Button>
            )
          ) : null}
        </section>
      </DialogContent>
    </Dialog>
  );
}
