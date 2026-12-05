/** Fixed patient summary card of the chart (screen 05): the same on every tab. */
import { useTranslation } from 'react-i18next';

import type { PatientChart } from '@mjolnir/schemas';

import { FlagBadge, StatusBadge } from '@/features/emr/status-badge';
import { useFormatters } from '@/lib/format';
import { cn } from '@/lib/utils';

import { ageText, useCatalog } from './shared';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] gap-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

export function SideCard({ chart }: { chart: PatientChart }) {
  const { t } = useTranslation('chart');
  const fmt = useFormatters();
  const { patient, contacts, conditions, allergies, activeMedications, openNextSteps } = chart;
  const org = patient.organizationId;
  const hold = useCatalog('hold_reason', org);
  const relationship = useCatalog('relationship', org);
  const specialty = useCatalog('specialty', org);
  const views = useCatalog('photo_view', org);
  const cleft = conditions.find((c) => c.isCleftDiagnosis);
  const next = openNextSteps[0];
  const guardians = contacts.filter((c) => c.isLegalGuardian || c.name);
  const activeAllergies = allergies.filter((a) => a.status === 'active');

  const suggestionText = (key: string) => {
    const [kind, code = ''] = key.split(':');
    if (kind === 'photo') return t('suggest_photo', { view: views.label(code) });
    return t(`suggest_consent_${code}`, { defaultValue: key });
  };

  return (
    <aside aria-label={t('summary')} className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex items-start gap-3">
        {patient.photoUrl ? (
          <img src={patient.photoUrl} alt="" className="size-20 shrink-0 rounded-md object-cover" />
        ) : (
          <div className="flex size-20 shrink-0 items-center justify-center rounded-md border border-dashed p-1 text-center text-xs text-muted-foreground">
            {t('no_photo')}
          </div>
        )}
        <div className="min-w-0 space-y-1">
          <h1 className="text-lg leading-tight font-semibold break-words">{patient.displayName}</h1>
          <p className="text-sm text-muted-foreground">
            {ageText(t, patient.ageYears, patient.ageMonths)} · {t(`sex.${patient.sex}`)}
          </p>
          <p className="text-xs text-muted-foreground">
            {t('born', { date: fmt.wall.date(patient.birthDate) })}
          </p>
          <p className="font-mono text-sm">{patient.mrn}</p>
          <StatusBadge status={patient.candidacyStatus} />
        </div>
      </div>

      {cleft ? (
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-muted-foreground uppercase">
            {t('cleft_diagnosis')}
          </p>
          <p className="text-sm">
            <span className="font-mono">{cleft.icd10Code}</span> {cleft.description ?? ''}
            {cleft.side ? ` · ${t(`side.${cleft.side}`)}` : ''}
          </p>
        </div>
      ) : null}

      {patient.candidacyStatus === 'on_hold' ? (
        <div className="rounded-md bg-[#fdebd3] p-2 text-sm text-[#6b2c00]">
          <p className="font-semibold">{t('on_hold_reason')}</p>
          <p>{patient.holdReasonCode ? hold.label(patient.holdReasonCode) : t('none')}</p>
          {patient.holdNotes ? <p className="text-xs">{patient.holdNotes}</p> : null}
        </div>
      ) : null}

      <div
        className={cn(
          'rounded-md border p-2 text-sm',
          next?.overdue ? 'border-[#a4161a] bg-[#f9dcdc] text-[#a4161a]' : 'bg-muted/40',
        )}
      >
        <p className="text-xs font-semibold uppercase">{t('next_step')}</p>
        {next ? (
          <>
            <p className="font-medium">{next.what}</p>
            <p className="text-xs">
              {specialty.label(next.specialtyCode)}
              {next.assigneeName ? ` · ${next.assigneeName}` : ''}
              {next.dueDate
                ? ` · ${next.overdue ? t('overdue_since') : t('due_by')} ${fmt.wall.date(next.dueDate)}`
                : ''}
            </p>
          </>
        ) : (
          <p>{t('no_next_step')}</p>
        )}
      </div>

      <dl className="space-y-1.5">
        {chart.lastDone ? (
          <Row label={t('last_done')}>
            {chart.lastDone.text} · {fmt.date(chart.lastDone.at)}
          </Row>
        ) : null}
        {chart.rounds.length > 0 ? (
          <Row label={t('round')}>{chart.rounds.map((r) => r.name).join(', ')}</Row>
        ) : null}
        <Row label={t('allergies')}>
          {activeAllergies.length > 0
            ? activeAllergies.map((a) => a.substance).join(', ')
            : t('none_known')}
        </Row>
        <Row label={t('weight')}>
          {chart.latestWeight
            ? `${chart.latestWeight.value} ${chart.latestWeight.unit ?? ''} · ${fmt.date(chart.latestWeight.at)}`
            : t('none')}
        </Row>
        <Row label={t('guardian')}>
          {guardians.length === 0 ? (
            t('none')
          ) : (
            <ul className="space-y-1">
              {guardians.map((g) => (
                <li key={g.id}>
                  {g.name} ({relationship.label(g.relationshipCode)}
                  {g.isLegalGuardian ? `, ${t('legal_guardian')}` : ''})
                  {g.phone ? (
                    <>
                      {' · '}
                      <a
                        className="font-mono text-primary underline"
                        href={
                          g.whatsapp
                            ? `https://wa.me/${g.phone.replace(/\D/g, '')}`
                            : `tel:${g.phone}`
                        }
                      >
                        {g.whatsapp ? t('whatsapp') : t('phone')} {g.phone}
                      </a>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Row>
      </dl>

      <div className="flex flex-wrap gap-1.5">
        {patient.outOfTown ? <FlagBadge tone="out_of_town">{t('out_of_town')}</FlagBadge> : null}
        {patient.support.transport ? (
          <FlagBadge tone="neutral">{t('needs_transport')}</FlagBadge>
        ) : null}
        {patient.support.lodging ? (
          <FlagBadge tone="neutral">{t('needs_lodging')}</FlagBadge>
        ) : null}
        {patient.support.financial ? (
          <FlagBadge tone="neutral">{t('needs_financial')}</FlagBadge>
        ) : null}
        {patient.interpreterNeeded ? (
          <FlagBadge tone="neutral">{t('interpreter')}</FlagBadge>
        ) : null}
      </div>

      {activeMedications.length > 0 ? (
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-muted-foreground uppercase">
            {t('active_medication')}
          </p>
          <ul className="text-sm">
            {activeMedications.map((m) => (
              <li key={m.id}>
                {m.medication} · {m.dose}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {chart.suggestions.length > 0 ? (
        <div className="space-y-1 rounded-md border border-dashed p-2">
          <p className="text-xs font-semibold text-muted-foreground uppercase">
            {t('suggested_not_required')}
          </p>
          <ul className="space-y-0.5 text-sm">
            {chart.suggestions.map((s) => (
              <li key={s}>○ {suggestionText(s)}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </aside>
  );
}
