/** Photos & videos tab plus the signed consents. Everything here is suggested, never required. */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { MEDIA_SESSIONS, type PatientChart } from '@mjolnir/schemas';

import { DatePicker } from '@/components/date-picker';
import { Field } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { uploadFile } from '@/features/files/api';
import { todayIso, useFormatters } from '@/lib/format';

import { consentsQuery, mediaQuery, useAddConsent, useAddMedia, useDeleteMedia } from './api';
import { controlClass, FormDialog, Panel, useCatalog } from './shared';

type Session = (typeof MEDIA_SESSIONS)[number];
type ConsentType = 'surgery' | 'photo_data_use';

function MediaDialog({
  open,
  onOpenChange,
  chart,
  roundId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chart: PatientChart;
  roundId?: string;
  onSaved?: () => void;
}) {
  const { t } = useTranslation('chart');
  const add = useAddMedia(chart.patient.id);
  const views = useCatalog('photo_view', chart.patient.organizationId);
  const [file, setFile] = useState<File | null>(null);
  const [view, setView] = useState('');
  const [session, setSession] = useState<Session>(roundId ? 'screening' : 'registration');
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const isVideo = file?.type.startsWith('video/') ?? false;

  const submit = async () => {
    if (!file) return;
    setUploadError(null);
    setBusy(true);
    try {
      const record = await uploadFile(file);
      add.mutate(
        {
          fileId: record.id,
          session,
          ...(view && !isVideo ? { viewCode: view } : {}),
          ...(roundId ? { roundId } : {}),
        },
        {
          onSuccess: () => {
            onOpenChange(false);
            onSaved?.();
          },
        },
      );
    } catch (error) {
      setUploadError(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          add.reset();
          setFile(null);
          setView('');
          setUploadError(null);
        }
        onOpenChange(next);
      }}
      title={t('media_upload')}
      description={t('media_never_required')}
      onSubmit={() => void submit()}
      busy={busy || add.isPending}
      error={uploadError ?? add.error}
    >
      <Field label={t('media_file')}>
        {(props) => (
          <Input
            {...props}
            type="file"
            accept="image/*,video/*"
            className={controlClass}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('media_session')}>
          {(props) => (
            <Select
              {...props}
              className={controlClass}
              value={session}
              onChange={(event) => setSession(event.target.value as Session)}
            >
              {MEDIA_SESSIONS.map((s) => (
                <option key={s} value={s}>
                  {t(`media_sessions.${s}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('media_view')}>
          {(props) => (
            <Select
              {...props}
              className={controlClass}
              value={view}
              disabled={isVideo}
              onChange={(event) => setView(event.target.value)}
            >
              <option value="">{t('none')}</option>
              {views.entries.map((entry) => (
                <option key={entry.code} value={entry.code}>
                  {views.label(entry.code)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
    </FormDialog>
  );
}

function ConsentDialog({
  open,
  onOpenChange,
  patientId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientId: string;
}) {
  const { t } = useTranslation('chart');
  const add = useAddConsent(patientId);
  const [type, setType] = useState<ConsentType>('surgery');
  const [signedOn, setSignedOn] = useState(todayIso());
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);

  const submit = async () => {
    setUploadError(null);
    setBusy(true);
    try {
      const fileId = file ? (await uploadFile(file)).id : undefined;
      add.mutate(
        {
          type,
          ...(fileId ? { fileId } : {}),
          ...(signedOn ? { signedAt: `${signedOn}T12:00:00.000Z` } : {}),
        },
        { onSuccess: () => onOpenChange(false) },
      );
    } catch (error) {
      setUploadError(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          add.reset();
          setFile(null);
          setUploadError(null);
        }
        onOpenChange(next);
      }}
      title={t('consent_add')}
      description={t('consent_hint')}
      onSubmit={() => void submit()}
      busy={busy || add.isPending}
      error={uploadError ?? add.error}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('consent_type')}>
          {(props) => (
            <Select
              {...props}
              className={controlClass}
              value={type}
              onChange={(event) => setType(event.target.value as ConsentType)}
            >
              {(['surgery', 'photo_data_use'] as const).map((c) => (
                <option key={c} value={c}>
                  {t(`consent_types.${c}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('consent_signed')}>
          {(props) => (
            <DatePicker id={props.id} mode="date" value={signedOn} onChange={setSignedOn} />
          )}
        </Field>
      </div>
      <Field label={t('consent_file')}>
        {(props) => (
          <Input
            {...props}
            type="file"
            accept="image/*,application/pdf"
            className={controlClass}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        )}
      </Field>
    </FormDialog>
  );
}

export function MediaTab({
  chart,
  roundId,
  onSaved,
}: {
  chart: PatientChart;
  /** Screening section: media are tagged with the round and `onSaved` covers the station. */
  roundId?: string;
  onSaved?: () => void;
}) {
  const { t } = useTranslation('chart');
  const fmt = useFormatters();
  const id = chart.patient.id;
  const media = useQuery(mediaQuery(id));
  const consents = useQuery(consentsQuery(id));
  const remove = useDeleteMedia(id);
  const views = useCatalog('photo_view', chart.patient.organizationId);
  const [filter, setFilter] = useState<'all' | 'photo' | 'video'>('all');
  const [uploading, setUploading] = useState(false);
  const [consentOpen, setConsentOpen] = useState(false);

  const items = (media.data ?? []).filter((m) => filter === 'all' || m.kind === filter);
  const groups = MEDIA_SESSIONS.map((session) => ({
    session,
    items: items.filter((m) => m.session === session),
  })).filter((g) => g.items.length > 0);
  const missing = chart.suggestions.filter((s) => s.startsWith('photo:')).map((s) => s.slice(6));

  return (
    <div className="space-y-4">
      <Panel
        id="h-media"
        title={t('tab_media')}
        actions={
          <Button size="sm" className="min-h-11 md:min-h-8" onClick={() => setUploading(true)}>
            {t('media_upload')}
          </Button>
        }
      >
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('media_filter')}>
          {(['all', 'photo', 'video'] as const).map((f) => (
            <Button
              key={f}
              size="sm"
              variant={filter === f ? 'default' : 'outline'}
              aria-pressed={filter === f}
              className="min-h-11 md:min-h-8"
              onClick={() => setFilter(f)}
            >
              {t(`media_filter_${f}`)} ·{' '}
              {(media.data ?? []).filter((m) => f === 'all' || m.kind === f).length}
            </Button>
          ))}
        </div>
        {missing.length > 0 ? (
          <p
            role="note"
            className="rounded-md border border-dashed p-2 text-sm text-muted-foreground"
          >
            {t('media_missing', { views: missing.map((v) => views.label(v)).join(', ') })}
          </p>
        ) : null}
        {media.isPending ? (
          <p className="text-sm text-muted-foreground">{t('loading')}</p>
        ) : groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('media_empty')}</p>
        ) : (
          groups.map((group) => (
            <div key={group.session} className="space-y-2">
              <h3 className="text-sm font-semibold">{t(`media_sessions.${group.session}`)}</h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {group.items.map((m) => (
                  <figure key={m.id} className="space-y-1">
                    {m.url ? (
                      m.kind === 'video' ? (
                        <video
                          src={m.url}
                          controls
                          className="aspect-square w-full rounded-md bg-muted object-cover"
                        />
                      ) : (
                        <img
                          src={m.url}
                          alt={m.viewCode ? views.label(m.viewCode) : t('media_photo')}
                          className="aspect-square w-full rounded-md bg-muted object-cover"
                        />
                      )
                    ) : (
                      <div className="aspect-square w-full rounded-md bg-muted" />
                    )}
                    <figcaption className="flex items-start justify-between gap-1 text-xs">
                      <span>
                        {m.viewCode ? views.label(m.viewCode) : t(`media_kind.${m.kind}`)}
                        <span className="block text-muted-foreground">{fmt.date(m.takenAt)}</span>
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="min-h-11 md:min-h-8"
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(m.id)}
                      >
                        {t('delete')}
                      </Button>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          ))
        )}
        <p className="text-xs text-muted-foreground">{t('media_never_required')}</p>
      </Panel>

      <Panel
        id="h-consents"
        title={t('consents_title')}
        actions={
          <Button
            size="sm"
            variant="outline"
            className="min-h-11 md:min-h-8"
            onClick={() => setConsentOpen(true)}
          >
            {t('consent_add')}
          </Button>
        }
      >
        {chart.suggestions.some((s) => s.startsWith('consent:')) ? (
          <ul
            role="note"
            className="space-y-0.5 rounded-md border border-dashed p-2 text-sm text-muted-foreground"
          >
            {chart.suggestions
              .filter((s) => s.startsWith('consent:'))
              .map((s) => (
                <li key={s}>○ {t(`suggest_consent_${s.slice(8)}`)}</li>
              ))}
          </ul>
        ) : null}
        {consents.data && consents.data.length > 0 ? (
          <ul className="divide-y text-sm">
            {consents.data.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  {t(`consent_types.${c.type}`)} · {fmt.date(c.signedAt)}
                </span>
                {c.fileUrl ? (
                  <a
                    href={c.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary underline"
                  >
                    {t('open')}
                  </a>
                ) : (
                  <span className="text-xs text-muted-foreground">{t('consent_no_file')}</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t('consents_empty')}</p>
        )}
      </Panel>
      <MediaDialog
        open={uploading}
        onOpenChange={setUploading}
        chart={chart}
        {...(roundId ? { roundId } : {})}
        {...(onSaved ? { onSaved } : {})}
      />
      <ConsentDialog open={consentOpen} onOpenChange={setConsentOpen} patientId={id} />
    </div>
  );
}
