/**
 * WhatsApp administration (plan/18): sending numbers with their send limit and the message
 * templates with their variants. Linking a phone (Baileys QR) arrives with the driver; until
 * then every send is recorded as failed `driver_unavailable`.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { TEMPLATE_VARIABLES, unknownTemplateVariables, WaSenderBody } from '@mjolnir/schemas';

import { ErrorAlert, Field, PageHeader, SubmitButton } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { applyServerErrors, typeboxResolver } from '@/lib/forms';
import { fieldErrorsOf } from '@/lib/request';

import {
  sendersQuery,
  templatesQuery,
  waApi,
  waKeys,
  type WaSender,
  type WaTemplate,
} from './api.js';
import { useOrg } from '../emr/org-context.js';

interface SenderForm {
  organizationId: string;
  phone: string;
  label: string;
  rateMessages: number;
  rateSeconds: number;
  jitterMinS: number;
  jitterMaxS: number;
}

export function WhatsAppAdminPage() {
  const { t } = useTranslation('whatsapp');
  const org = useOrg();
  const senders = useQuery(sendersQuery());
  const templates = useQuery(templatesQuery());
  const [sender, setSender] = useState<WaSender | 'new' | null>(null);
  const [template, setTemplate] = useState<WaTemplate | 'new' | null>(null);
  const orgName = (id: string) => org.organizations.find((item) => item.id === id)?.name ?? id;

  return (
    <div className="space-y-6">
      <PageHeader title={t('panel.admin_title')} description={t('panel.admin_description')} />
      <Alert>
        <AlertDescription>{t('panel.driver_pending')}</AlertDescription>
      </Alert>

      <Card>
        <CardHeader className="flex-row items-start justify-between gap-4">
          <div className="space-y-1">
            <CardTitle>{t('panel.senders')}</CardTitle>
            <CardDescription>{t('panel.senders_hint')}</CardDescription>
          </div>
          <Button onClick={() => setSender('new')}>
            <Plus aria-hidden="true" />
            {t('panel.add_sender')}
          </Button>
        </CardHeader>
        <CardContent>
          <ErrorAlert error={senders.error} />
          {senders.isPending ? <Skeleton className="h-16 w-full" /> : null}
          {senders.data?.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('panel.no_senders')}</p>
          ) : null}
          {senders.data && senders.data.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('panel.label')}</TableHead>
                  <TableHead>{t('panel.phone')}</TableHead>
                  <TableHead>{t('panel.organization')}</TableHead>
                  <TableHead>{t('panel.limit')}</TableHead>
                  <TableHead>{t('panel.col_status')}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {senders.data.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">{item.label}</TableCell>
                    <TableCell>{item.phone}</TableCell>
                    <TableCell>{orgName(item.organizationId)}</TableCell>
                    <TableCell>
                      {t('panel.rate_limit', {
                        messages: item.rateMessages,
                        seconds: item.rateSeconds,
                        min: item.jitterMinS,
                        max: item.jitterMaxS,
                      })}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{t(`panel.sender_status.${item.status}`)}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="sm" onClick={() => setSender(item)}>
                        {t('panel.edit')}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-start justify-between gap-4">
          <div className="space-y-1">
            <CardTitle>{t('panel.templates')}</CardTitle>
            <CardDescription>
              {t('panel.templates_hint', {
                variables: TEMPLATE_VARIABLES.map((name) => `{${name}}`).join(' '),
              })}
            </CardDescription>
          </div>
          <Button onClick={() => setTemplate('new')}>
            <Plus aria-hidden="true" />
            {t('panel.add_template')}
          </Button>
        </CardHeader>
        <CardContent>
          <ErrorAlert error={templates.error} />
          {templates.isPending ? <Skeleton className="h-16 w-full" /> : null}
          {templates.data?.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('panel.no_templates')}</p>
          ) : null}
          {templates.data && templates.data.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('panel.name')}</TableHead>
                  <TableHead>{t('panel.locale')}</TableHead>
                  <TableHead>{t('panel.organization')}</TableHead>
                  <TableHead>{t('panel.variants_label')}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {templates.data.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">{item.name}</TableCell>
                    <TableCell>{item.locale}</TableCell>
                    <TableCell>{orgName(item.organizationId)}</TableCell>
                    <TableCell className="max-w-md truncate">{item.variants[0]?.body}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="sm" onClick={() => setTemplate(item)}>
                        {t('panel.edit')}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </CardContent>
      </Card>

      {sender ? (
        <SenderDialog sender={sender === 'new' ? null : sender} onClose={() => setSender(null)} />
      ) : null}
      {template ? (
        <TemplateDialog
          template={template === 'new' ? null : template}
          onClose={() => setTemplate(null)}
        />
      ) : null}
    </div>
  );
}

function SenderDialog({ sender, onClose }: { sender: WaSender | null; onClose: () => void }) {
  const { t } = useTranslation('whatsapp');
  const org = useOrg();
  const queryClient = useQueryClient();
  const form = useForm<SenderForm>({
    resolver: typeboxResolver(WaSenderBody),
    defaultValues: {
      organizationId:
        sender?.organizationId ?? org.defaultOrganizationId ?? org.organizations[0]?.id ?? '',
      phone: sender?.phone ?? '',
      label: sender?.label ?? '',
      rateMessages: sender?.rateMessages ?? 1,
      rateSeconds: sender?.rateSeconds ?? 20,
      jitterMinS: sender?.jitterMinS ?? 2,
      jitterMaxS: sender?.jitterMaxS ?? 8,
    },
  });
  const save = useMutation({
    mutationFn: (values: SenderForm) => {
      if (!sender) return waApi.createSender(values);
      const { organizationId: _organization, ...rest } = values;
      return waApi.updateSender(sender.id, rest);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: waKeys.all });
      onClose();
    },
    onError: (error) => applyServerErrors(form.setError, error),
  });
  const errors = form.formState.errors;
  const number = { valueAsNumber: true } as const;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{sender ? t('panel.edit_sender') : t('panel.add_sender')}</DialogTitle>
          <DialogDescription>{t('panel.sender_dialog_hint')}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={form.handleSubmit((values) => save.mutate(values))}>
          <Field label={t('panel.label')} error={errors.label?.message}>
            {(props) => <Input {...props} {...form.register('label')} />}
          </Field>
          <Field label={t('panel.phone')} error={errors.phone?.message}>
            {(props) => <Input {...props} inputMode="tel" {...form.register('phone')} />}
          </Field>
          <Field label={t('panel.organization')} error={errors.organizationId?.message}>
            {(props) => (
              <Select {...props} disabled={Boolean(sender)} {...form.register('organizationId')}>
                {org.organizations.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label={t('panel.rate_messages')} error={errors.rateMessages?.message}>
              {(props) => (
                <Input
                  {...props}
                  type="number"
                  min={1}
                  max={60}
                  {...form.register('rateMessages', number)}
                />
              )}
            </Field>
            <Field label={t('panel.rate_seconds')} error={errors.rateSeconds?.message}>
              {(props) => (
                <Input
                  {...props}
                  type="number"
                  min={1}
                  max={3600}
                  {...form.register('rateSeconds', number)}
                />
              )}
            </Field>
            <Field label={t('panel.jitter_min')} error={errors.jitterMinS?.message}>
              {(props) => (
                <Input
                  {...props}
                  type="number"
                  min={0}
                  max={600}
                  {...form.register('jitterMinS', number)}
                />
              )}
            </Field>
            <Field label={t('panel.jitter_max')} error={errors.jitterMaxS?.message}>
              {(props) => (
                <Input
                  {...props}
                  type="number"
                  min={0}
                  max={600}
                  {...form.register('jitterMaxS', number)}
                />
              )}
            </Field>
          </div>
          <p className="text-xs text-muted-foreground">{t('panel.rate_hint')}</p>
          <ErrorAlert
            error={
              save.error && Object.keys(fieldErrorsOf(save.error)).length === 0 ? save.error : null
            }
          />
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

function TemplateDialog({
  template,
  onClose,
}: {
  template: WaTemplate | null;
  onClose: () => void;
}) {
  const { t } = useTranslation('whatsapp');
  const org = useOrg();
  const queryClient = useQueryClient();
  const [name, setName] = useState(template?.name ?? '');
  const [locale, setLocale] = useState(template?.locale ?? 'es');
  const [organizationId, setOrganizationId] = useState(
    template?.organizationId ?? org.defaultOrganizationId ?? org.organizations[0]?.id ?? '',
  );
  const [variants, setVariants] = useState<string[]>(template?.variants.map((v) => v.body) ?? ['']);
  const [problems, setProblems] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: () => {
      const cleaned = variants.map((variant) => variant.trim()).filter(Boolean);
      return template
        ? waApi.updateTemplate(template.id, { name, locale, variants: cleaned })
        : waApi.createTemplate({ organizationId, name, locale, variants: cleaned });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: waKeys.all });
      onClose();
    },
    onError: (error) => setProblems(fieldErrorsOf(error)),
  });

  const unknownIn = (body: string) => unknownTemplateVariables(body);
  const hasUnknown = variants.some((variant) => unknownIn(variant).length > 0);
  const filled = variants.filter((variant) => variant.trim() !== '').length;
  const update = (index: number, value: string) =>
    setVariants((current) => current.map((item, i) => (i === index ? value : item)));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{template ? t('panel.edit_template') : t('panel.add_template')}</DialogTitle>
          <DialogDescription>
            {t('panel.allowed_variables', {
              variables: TEMPLATE_VARIABLES.map((variable) => `{${variable}}`).join(' '),
            })}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            setProblems({});
            save.mutate();
          }}
        >
          <Field label={t('panel.name')} error={problems.name}>
            {(props) => (
              <Input
                {...props}
                value={name}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label={t('panel.locale')} error={problems.locale}>
              {(props) => (
                <Select {...props} value={locale} onChange={(e) => setLocale(e.target.value)}>
                  <option value="es">{t('common:locale.es')}</option>
                  <option value="en">{t('common:locale.en')}</option>
                </Select>
              )}
            </Field>
            <Field label={t('panel.organization')}>
              {(props) => (
                <Select
                  {...props}
                  value={organizationId}
                  disabled={Boolean(template)}
                  onChange={(e) => setOrganizationId(e.target.value)}
                >
                  {org.organizations.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          {variants.map((variant, index) => {
            const unknown = unknownIn(variant);
            const error =
              unknown.length > 0
                ? t('panel.unknown_variable', { variables: unknown.map((v) => `{${v}}`).join(' ') })
                : problems[`variants.${index}`];
            return (
              <Field
                key={index}
                label={t('panel.variant_n', { n: index + 1 })}
                error={error}
                hint={index === 0 ? t('panel.variants_hint') : undefined}
              >
                {(props) => (
                  <div className="grid gap-2">
                    <Textarea
                      {...props}
                      rows={4}
                      maxLength={2000}
                      value={variant}
                      onChange={(e) => update(index, e.target.value)}
                    />
                    {variants.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="justify-self-end"
                        onClick={() =>
                          setVariants((current) => current.filter((_, i) => i !== index))
                        }
                      >
                        {t('panel.remove_variant')}
                      </Button>
                    ) : null}
                  </div>
                )}
              </Field>
            );
          })}
          {variants.length < 10 ? (
            <Button
              type="button"
              variant="outline"
              className="justify-self-start"
              onClick={() => setVariants((current) => [...current, ''])}
            >
              {t('panel.add_variant')}
            </Button>
          ) : null}
          <ErrorAlert
            error={
              save.error && Object.keys(fieldErrorsOf(save.error)).length === 0 ? save.error : null
            }
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:actions.cancel')}
            </Button>
            <SubmitButton
              busy={save.isPending}
              disabled={hasUnknown || filled === 0 || !name.trim()}
            >
              {t('common:actions.save')}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
