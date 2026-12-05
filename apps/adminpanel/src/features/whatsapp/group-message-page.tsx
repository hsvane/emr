/**
 * Group message (plan/18, wireframe WhatsApp): the audience is the filter of the patient list
 * that sent the user here (URL params = the `GET /v1/patients` filter keys). Preview first, then
 * send; messages go out paced by the number's rate limit, so a campaign takes a while.
 * A 422 `no_recipients` is shown by `ErrorAlert` through the `errors:no_recipients` message.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';

import { SMART_LISTS } from '@mjolnir/schemas';

import { DatePicker } from '@/components/date-picker';
import { ErrorAlert, Field, PageHeader, SubmitButton } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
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
  campaignsQuery,
  savedListsQuery,
  sendersQuery,
  templatesQuery,
  waApi,
  waKeys,
  type Campaign,
  type CampaignBody,
  type CampaignPreview,
} from './api.js';
import { intervalSeconds, usedVariables } from './logic.js';
import { organizationsQuery } from '../emr/api.js';
import { useOrg } from '../emr/org-context.js';

/** Keys of `GET /v1/patients` that are not part of the audience filter. */
const NON_FILTER_KEYS = new Set(['limit', 'cursor']);
const ACTIVE_CAMPAIGN = new Set(['queued', 'sending']);

type Translate = TFunction<'whatsapp'>;

export function GroupMessagePage() {
  const { t } = useTranslation('whatsapp');
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const formatters = useFormatters();
  const org = useOrg();
  const orgs = useQuery(organizationsQuery());
  const saved = useQuery(savedListsQuery());

  const filter = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [key, value] of params.entries()) {
      if (value && !NON_FILTER_KEYS.has(key)) out[key] = value;
    }
    return out;
  }, [params]);

  const [chosenOrg, setChosenOrg] = useState('');
  const organizationId =
    chosenOrg ||
    filter.organizationId ||
    org.defaultOrganizationId ||
    org.organizations[0]?.id ||
    '';
  const [senderId, setSenderId] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [audience, setAudience] = useState<'guardians' | 'all_contacts'>('guardians');
  const [onlyReplied, setOnlyReplied] = useState(false);
  const [values, setValues] = useState({ date: '', time: '', hospital: '' });
  const [preview, setPreview] = useState<CampaignPreview | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const senders = useQuery({ ...sendersQuery(organizationId), enabled: Boolean(organizationId) });
  const templates = useQuery({
    ...templatesQuery(organizationId),
    enabled: Boolean(organizationId),
  });
  const campaigns = useQuery({
    ...campaignsQuery(organizationId || undefined),
    refetchInterval: (query) =>
      query.state.data?.some((campaign) => ACTIVE_CAMPAIGN.has(campaign.status)) ? 5000 : false,
  });

  const sender = senders.data?.find((item) => item.id === senderId) ?? senders.data?.[0];
  const template = templates.data?.find((item) => item.id === templateId) ?? templates.data?.[0];
  const needed = usedVariables(template?.variants.map((variant) => variant.body) ?? []);

  const body: CampaignBody | null =
    organizationId && sender && template
      ? {
          organizationId,
          senderId: sender.id,
          templateId: template.id,
          filter,
          values: {
            ...(needed.has('date') && values.date
              ? { date: formatters.wall.date(values.date) }
              : {}),
            ...(needed.has('time') && values.time ? { time: values.time } : {}),
            ...(needed.has('hospital') && values.hospital ? { hospital: values.hospital } : {}),
          },
          onlyRepliedBefore: onlyReplied,
          audience,
        }
      : null;

  const previewMutation = useMutation({
    mutationFn: (payload: CampaignBody) => waApi.preview(payload),
    onSuccess: setPreview,
  });
  const sendMutation = useMutation({
    mutationFn: (payload: CampaignBody) => waApi.send(payload),
    onSuccess: (campaign) => {
      setPreview(null);
      setSelected(campaign.id);
      void queryClient.invalidateQueries({ queryKey: waKeys.all });
    },
  });

  const changed =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value);
      setPreview(null);
    };
  const setList = (list: string) => {
    const next = new URLSearchParams(params);
    if (list) next.set('list', list);
    else next.delete('list');
    setParams(next);
    setPreview(null);
  };
  const filterLabel = (key: string, value: string) => {
    if (key === 'list') {
      const savedName = saved.data?.find((item) => item.id === value || item.name === value)?.name;
      return t(`panel.lists.${value}`, { defaultValue: savedName ?? value });
    }
    if (key === 'organizationId')
      return orgs.data?.find((item) => item.id === value)?.name ?? value;
    if (key === 'status') return t(`common:emr_status.${value}`, { defaultValue: value });
    return value;
  };

  const estimate =
    preview && sender ? Math.ceil((preview.recipients * intervalSeconds(sender)) / 60) : 0;
  const campaignList = campaigns.data ?? [];
  const detail = campaignList.find((campaign) => campaign.id === selected);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('panel.title')}
        description={t('panel.description')}
        actions={
          <Button variant="outline" asChild>
            <Link to="/patients">{t('panel.back_to_patients')}</Link>
          </Button>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>{t('panel.audience')}</CardTitle>
          <CardDescription>{t('panel.audience_hint')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {Object.keys(filter).length > 0 ? (
              Object.entries(filter).map(([key, value]) => (
                <Badge key={key} variant="secondary">
                  {t(`panel.filters.${key}`, { defaultValue: key })}: {filterLabel(key, value)}
                </Badge>
              ))
            ) : (
              <span className="text-sm text-muted-foreground">{t('panel.no_filter')}</span>
            )}
          </div>
          {!filter.list ? (
            <Field label={t('panel.choose_list')}>
              {(props) => (
                <Select {...props} value="" onChange={(event) => setList(event.target.value)}>
                  <option value="">—</option>
                  {SMART_LISTS.map((key) => (
                    <option key={key} value={key}>
                      {t(`panel.lists.${key}`)}
                    </option>
                  ))}
                  {(saved.data ?? []).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('panel.audience_kind')}>
              {(props) => (
                <Select
                  {...props}
                  value={audience}
                  onChange={(event) =>
                    changed(setAudience)(event.target.value as 'guardians' | 'all_contacts')
                  }
                >
                  <option value="guardians">{t('panel.audience_guardians')}</option>
                  <option value="all_contacts">{t('panel.audience_all')}</option>
                </Select>
              )}
            </Field>
            {org.organizations.length > 1 ? (
              <Field label={t('panel.organization')}>
                {(props) => (
                  <Select
                    {...props}
                    value={organizationId}
                    onChange={(event) => {
                      setChosenOrg(event.target.value);
                      setSenderId('');
                      setTemplateId('');
                      setPreview(null);
                    }}
                  >
                    {org.organizations.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            ) : null}
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={onlyReplied}
              onChange={(event) => changed(setOnlyReplied)(event.target.checked)}
              className="size-4"
            />
            {t('panel.only_replied')}
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('panel.message')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {senders.isPending || templates.isPending ? <Skeleton className="h-24 w-full" /> : null}
          <ErrorAlert error={senders.error ?? templates.error} />
          {senders.data?.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('panel.no_senders')}</p>
          ) : null}
          {templates.data?.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('panel.no_templates')}</p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t('panel.sender')}
              hint={
                sender
                  ? t('panel.rate_limit', {
                      messages: sender.rateMessages,
                      seconds: sender.rateSeconds,
                      min: sender.jitterMinS,
                      max: sender.jitterMaxS,
                    })
                  : undefined
              }
            >
              {(props) => (
                <Select
                  {...props}
                  value={sender?.id ?? ''}
                  onChange={(event) => changed(setSenderId)(event.target.value)}
                >
                  {(senders.data ?? []).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label} · {item.phone}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field
              label={t('panel.template')}
              hint={template ? t('panel.variants', { count: template.variants.length }) : undefined}
            >
              {(props) => (
                <Select
                  {...props}
                  value={template?.id ?? ''}
                  onChange={(event) => changed(setTemplateId)(event.target.value)}
                >
                  {(templates.data ?? []).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({item.locale})
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {needed.has('date') ? (
              <Field label={t('panel.var_date')}>
                {(props) => (
                  <DatePicker
                    {...props}
                    mode="date"
                    value={values.date}
                    onChange={(date) => {
                      setValues((current) => ({ ...current, date }));
                      setPreview(null);
                    }}
                  />
                )}
              </Field>
            ) : null}
            {needed.has('time') ? (
              <Field label={t('panel.var_time')}>
                {(props) => (
                  <Input
                    {...props}
                    value={values.time}
                    maxLength={20}
                    onChange={(event) => {
                      setValues((current) => ({ ...current, time: event.target.value }));
                      setPreview(null);
                    }}
                  />
                )}
              </Field>
            ) : null}
            {needed.has('hospital') ? (
              <Field label={t('panel.var_hospital')}>
                {(props) => (
                  <Input
                    {...props}
                    value={values.hospital}
                    maxLength={200}
                    onChange={(event) => {
                      setValues((current) => ({ ...current, hospital: event.target.value }));
                      setPreview(null);
                    }}
                  />
                )}
              </Field>
            ) : null}
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={!body || previewMutation.isPending}
            onClick={() => body && previewMutation.mutate(body)}
          >
            {t('panel.preview')}
          </Button>
          <ErrorAlert error={previewMutation.error} />
        </CardContent>
      </Card>

      {preview ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('panel.preview_title', { count: preview.recipients })}</CardTitle>
            <CardDescription>
              {t('panel.paced', {
                count: preview.recipients,
                minutes: Math.max(preview.estimatedMinutes, estimate),
              })}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {Object.keys(preview.skipped).length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {Object.entries(preview.skipped).map(([reason, count]) => (
                  <Badge key={reason} variant="outline">
                    {t(`panel.skip.${reason}`, { defaultValue: reason })}: {count}
                  </Badge>
                ))}
              </div>
            ) : null}
            {preview.samples.map((sample) => (
              <div key={sample.phone} className="rounded-md border bg-muted/40 p-3 text-sm">
                <p className="mb-1 text-xs text-muted-foreground">{sample.phone}</p>
                <p className="whitespace-pre-wrap">{sample.body}</p>
              </div>
            ))}
            <p className="text-sm text-muted-foreground">{t('panel.opt_out_note')}</p>
            <ErrorAlert error={sendMutation.error} />
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (body) sendMutation.mutate(body);
              }}
            >
              <SubmitButton busy={sendMutation.isPending} disabled={preview.recipients === 0}>
                {t('panel.send', { count: preview.recipients })}
              </SubmitButton>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('panel.campaigns')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <ErrorAlert error={campaigns.error} />
          {campaigns.isPending ? <Skeleton className="h-16 w-full" /> : null}
          {campaigns.data && campaignList.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('panel.no_campaigns')}</p>
          ) : null}
          {campaignList.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('panel.col_date')}</TableHead>
                  <TableHead>{t('panel.col_status')}</TableHead>
                  <TableHead>{t('panel.col_counts')}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaignList.map((campaign) => (
                  <TableRow key={campaign.id}>
                    <TableCell>{formatters.dateTime(campaign.createdAt)}</TableCell>
                    <TableCell>
                      <Badge variant={campaign.status === 'done' ? 'secondary' : 'outline'}>
                        {t(`panel.campaign_status.${campaign.status}`)}
                      </Badge>
                    </TableCell>
                    <TableCell>{countsText(campaign, t)}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="sm" onClick={() => setSelected(campaign.id)}>
                        {t('panel.details')}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
          {detail ? <CampaignDetail campaign={detail} /> : null}
        </CardContent>
      </Card>
    </div>
  );
}

function countsText(campaign: Campaign, t: Translate): string {
  const entries = Object.entries(campaign.counts);
  if (entries.length === 0) return '—';
  return entries
    .map(
      ([status, count]) => `${t(`panel.msg_status.${status}`, { defaultValue: status })}: ${count}`,
    )
    .join(' · ');
}

function CampaignDetail({ campaign }: { campaign: Campaign }) {
  const { t } = useTranslation('whatsapp');
  const total = Object.values(campaign.counts).reduce((sum, n) => sum + n, 0);
  return (
    <div className="space-y-2 rounded-md border p-4">
      <h3 className="text-sm font-semibold">
        {t('panel.detail_title', { total })} · {t(`panel.campaign_status.${campaign.status}`)}
      </h3>
      <ul className="grid gap-1 text-sm sm:grid-cols-2">
        {Object.entries(campaign.counts).map(([status, count]) => (
          <li key={status} className="flex items-center justify-between gap-2">
            <span>{t(`panel.msg_status.${status}`, { defaultValue: status })}</span>
            <span className="font-medium tabular-nums">{count}</span>
          </li>
        ))}
      </ul>
      {(campaign.counts.failed ?? 0) > 0 ? (
        <p className="text-xs text-muted-foreground">{t('panel.failed_hint')}</p>
      ) : null}
      {ACTIVE_CAMPAIGN.has(campaign.status) ? (
        <p className="text-xs text-muted-foreground">{t('panel.sending_hint')}</p>
      ) : null}
    </div>
  );
}
