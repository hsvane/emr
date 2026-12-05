/** Patient chart (plan/15, screen 05): side card + Overview, specialty, Studies, Rx, Media tabs. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';

import { useConfirm } from '@/components/confirm-dialog';
import { ErrorAlert } from '@/components/form';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/session';
import { patientKeys, patientsApi } from '@/features/patients/api';
import { baseLanguage } from '@/features/translations/display';
import { cn } from '@/lib/utils';

import { chartQuery } from './api';
import { MediaTab } from './media-tab';
import { OtherSpecialtiesTab } from './other-specialties-tab';
import { OverviewTab } from './overview';
import { PrescriptionsTab } from './prescriptions-tab';
import { useCatalog } from './shared';
import { SideCard } from './side-card';
import { SpecialtyTab } from './specialty-tab';
import { StudiesTab } from './studies-tab';

const SPECIALTY_PREFIX = 'spec-';

export function PatientChartPage() {
  const { t, i18n } = useTranslation('chart');
  const { id = '' } = useParams();
  const { me, can } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const remove = useMutation({
    mutationFn: () => patientsApi.remove(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: patientKeys.all });
      void navigate('/patients', { replace: true });
    },
  });
  const [params, setParams] = useSearchParams();
  const chart = useQuery(chartQuery(id));
  const specialty = useCatalog('specialty', chart.data?.patient.organizationId);
  const tab = params.get('tab') ?? 'overview';
  const translate = me.features.translation.enabled ? baseLanguage(i18n.language) : '';

  const setTab = (next: string) => {
    const copy = new URLSearchParams(params);
    if (next === 'overview') copy.delete('tab');
    else copy.set('tab', next);
    setParams(copy, { replace: true });
  };

  if (chart.isPending) {
    return (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }
  if (chart.isError) return <ErrorAlert error={chart.error} />;

  const data = chart.data;
  const tabs = [
    { key: 'overview', label: t('tab_overview') },
    ...specialty.entries.map((entry) => ({
      key: `${SPECIALTY_PREFIX}${entry.code}`,
      label: specialty.label(entry.code),
    })),
    { key: 'other', label: t('tab_other') },
    { key: 'studies', label: t('tab_studies') },
    { key: 'prescriptions', label: t('tab_prescriptions') },
    { key: 'media', label: t('tab_media') },
  ];
  const current = tabs.find((item) => item.key === tab) ?? tabs[0];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          <Link to="/patients" className="text-primary underline">
            {t('patients')}
          </Link>{' '}
          / <span className="text-foreground">{data.patient.displayName}</span>
        </p>
        {can('patients.delete') ? (
          <Button
            variant="outline"
            size="sm"
            className="min-h-11 text-destructive md:min-h-8"
            disabled={remove.isPending}
            onClick={async () => {
              const ok = await confirm({
                title: t('delete_patient.title', { name: data.patient.displayName }),
                description: t('delete_patient.description', { mrn: data.patient.mrn }),
                confirmLabel: t('delete_patient.confirm'),
              });
              if (ok) remove.mutate();
            }}
          >
            <Trash2 aria-hidden="true" />
            {t('delete_patient.button')}
          </Button>
        ) : null}
      </div>
      <ErrorAlert error={remove.error} />
      {dialog}
      <div className="grid gap-4 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
        <div className="lg:sticky lg:top-4">
          <SideCard chart={data} />
        </div>
        <section className="min-w-0 space-y-4">
          <div
            role="tablist"
            aria-label={t('sections')}
            className="flex gap-1 overflow-x-auto border-b"
          >
            {tabs.map((item) => {
              const selected = item.key === current?.key;
              const specialtyCode = item.key.startsWith(SPECIALTY_PREFIX)
                ? item.key.slice(SPECIALTY_PREFIX.length)
                : null;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setTab(item.key)}
                  className={cn(
                    'min-h-11 shrink-0 border-b-2 px-3 text-sm font-medium whitespace-nowrap',
                    selected
                      ? 'border-primary text-foreground'
                      : 'border-transparent text-muted-foreground hover:text-foreground',
                  )}
                >
                  {item.label}
                  {specialtyCode && !data.editableSpecialties.includes(specialtyCode) ? (
                    <span className="sr-only"> ({t('view_only_short')})</span>
                  ) : null}
                </button>
              );
            })}
          </div>
          <div role="tabpanel">
            {current?.key === 'overview' ? <OverviewTab chart={data} onOpenTab={setTab} /> : null}
            {current?.key.startsWith(SPECIALTY_PREFIX) ? (
              <SpecialtyTab
                key={current.key}
                chart={data}
                specialtyCode={current.key.slice(SPECIALTY_PREFIX.length)}
                label={current.label}
                translate={translate}
              />
            ) : null}
            {current?.key === 'other' ? (
              <OtherSpecialtiesTab chart={data} translate={translate} />
            ) : null}
            {current?.key === 'studies' ? <StudiesTab chart={data} /> : null}
            {current?.key === 'prescriptions' ? <PrescriptionsTab chart={data} /> : null}
            {current?.key === 'media' ? <MediaTab chart={data} /> : null}
          </div>
        </section>
      </div>
    </div>
  );
}
