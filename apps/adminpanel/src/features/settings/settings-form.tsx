/**
 * Settings form generated from the registry (spec §11.4, §16.2). Every setting is its own small
 * form: the control comes from the JSON Schema of the key, secrets are masked and only replaced,
 * read-only keys are displayed, and each save is one `PUT /v1/settings/:key`.
 */
import { useMutation } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorAlert, Field, SubmitButton } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useFormatters } from '@/lib/format';

import type { Setting } from './api.js';
import {
  ENUM_NAMES,
  controlOf,
  fromText,
  groupSettings,
  messagePath,
  needsStepUp,
  toText,
} from './schema.js';

export interface SettingsFormProps {
  settings: Setting[];
  /** Saves one key; the caller wraps it in step-up and cache invalidation. */
  onSave: (key: string, value: unknown) => Promise<unknown>;
}

export function SettingsForm({ settings, onSave }: SettingsFormProps) {
  const { t } = useTranslation('settings');
  const groups = useMemo(() => groupSettings(settings), [settings]);
  return (
    <div className="grid gap-6">
      {groups.map(([group, items]) => (
        <Card key={group}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {t(`groups.${group}`)}
              {items[0]?.scope === 'platform' ? (
                <Badge variant="outline">{t('scope.platform')}</Badge>
              ) : null}
            </CardTitle>
            {items.every((s) => !s.canWrite) ? (
              <CardDescription>{t('state.no_write')}</CardDescription>
            ) : null}
          </CardHeader>
          <CardContent className="grid gap-6">
            {items.map((setting) => (
              // The row remounts when the stored value changes, so its draft starts fresh.
              <SettingRow
                key={`${setting.key}:${setting.updatedAt ?? ''}:${JSON.stringify(setting.value)}`}
                setting={setting}
                onSave={onSave}
              />
            ))}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function SettingRow({
  setting,
  onSave,
}: {
  setting: Setting;
  onSave: SettingsFormProps['onSave'];
}) {
  const { t } = useTranslation('settings');
  const formatters = useFormatters();
  const control = useMemo(() => controlOf(setting.schema), [setting.schema]);
  const initial = setting.secret ? '' : toText(control, setting.value);
  const [text, setText] = useState(initial);
  // Secrets never show their value: the control appears only while replacing it.
  const [replacing, setReplacing] = useState(false);

  const save = useMutation({ mutationFn: (value: unknown) => onSave(setting.key, value) });
  const parsed = fromText(control, text);
  const parseError = parsed === undefined && text !== '' ? t('state.map_invalid') : undefined;
  const dirty = setting.secret ? replacing && text !== '' : text !== initial;
  const editable = setting.canWrite && !setting.readonly;
  const path = messagePath(setting.key);
  const label = t(`${path}.label`);
  const help = t(`${path}.help`);

  const submit = (value: unknown) => {
    if (value === undefined) return;
    save.mutate(value);
  };

  const badges = (
    <span className="flex flex-wrap gap-1">
      {setting.isDefault ? <Badge variant="secondary">{t('badges.default')}</Badge> : null}
      {setting.secret ? <Badge variant="outline">{t('badges.secret')}</Badge> : null}
      {setting.readonly ? <Badge variant="outline">{t('badges.readonly')}</Badge> : null}
      {setting.restartRequired ? (
        <Badge variant="destructive">{t('badges.restart_required')}</Badge>
      ) : null}
      {needsStepUp(setting.key) && editable ? (
        <Badge variant="outline">{t('badges.step_up')}</Badge>
      ) : null}
    </span>
  );
  const meta = (
    <span className="text-xs text-muted-foreground">
      {setting.updatedAt
        ? t('state.updated_at', { date: formatters.dateTime(setting.updatedAt) })
        : t('state.never_set')}
      {!setting.secret && !setting.isDefault
        ? ` · ${t('state.default_value', { value: toText(control, setting.defaultValue) || '—' })}`
        : null}
    </span>
  );

  if (setting.secret) {
    return (
      <form
        data-setting={setting.key}
        className="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit(parsed);
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label>{label}</Label>
          {badges}
        </div>
        <p className="text-xs text-muted-foreground">{help}</p>
        <ErrorAlert error={save.error} />
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">
            {setting.value === null ? t('state.secret_unset') : t('state.secret_set')}
          </span>
          {editable && !replacing ? (
            <>
              <Button type="button" size="sm" variant="outline" onClick={() => setReplacing(true)}>
                {t('actions.replace_secret')}
              </Button>
              {setting.value !== null && control.kind === 'string' && control.nullable ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={save.isPending}
                  onClick={() => submit(null)}
                >
                  {t('actions.clear_secret')}
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
        {replacing ? (
          <div className="flex flex-wrap items-end gap-2">
            <Input
              type="password"
              autoComplete="new-password"
              aria-label={label}
              value={text}
              onChange={(event) => setText(event.target.value)}
              className="max-w-sm"
            />
            <SubmitButton busy={save.isPending} disabled={!dirty}>
              {t('common:actions.save')}
            </SubmitButton>
            <Button type="button" variant="ghost" onClick={() => setReplacing(false)}>
              {t('actions.keep_secret')}
            </Button>
          </div>
        ) : null}
        {meta}
      </form>
    );
  }

  if (control.kind === 'boolean') {
    const checked = text === 'true';
    return (
      <div data-setting={setting.key} className="grid gap-2">
        <ErrorAlert error={save.error} />
        <div className="flex items-start gap-2">
          <Checkbox
            id={`setting-${setting.key}`}
            checked={checked}
            disabled={!editable || save.isPending}
            onCheckedChange={(next) => {
              const value = next === true;
              setText(String(value));
              submit(value);
            }}
          />
          <div className="grid gap-1">
            <Label htmlFor={`setting-${setting.key}`} className="flex flex-wrap gap-2">
              {label}
              {badges}
            </Label>
            <p className="text-xs text-muted-foreground">{help}</p>
            {meta}
          </div>
        </div>
      </div>
    );
  }

  const shared = {
    value: text,
    disabled: !editable,
    onChange: (event: { target: { value: string } }) => setText(event.target.value),
  };
  const enumName = ENUM_NAMES[setting.key];
  return (
    <form
      data-setting={setting.key}
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        submit(parsed);
      }}
    >
      <ErrorAlert error={save.error} />
      <Field
        label={
          <span className="flex flex-wrap gap-2">
            {label}
            {badges}
          </span>
        }
        hint={
          <>
            {help}
            {control.kind === 'list' ? ` ${t('state.list_hint')}` : null}
            {control.kind === 'map' ? ` ${t('state.map_hint')}` : null}
          </>
        }
        error={parseError}
      >
        {(props) => {
          if (control.kind === 'enum') {
            return (
              <Select {...props} {...shared} className="max-w-sm">
                {control.options.map((option) => (
                  <option key={option} value={option}>
                    {enumName ? t(`enums:${enumName}.${option}`) : option}
                  </option>
                ))}
              </Select>
            );
          }
          if (control.kind === 'integer') {
            return (
              <Input
                {...props}
                {...shared}
                type="number"
                inputMode="numeric"
                min={control.min}
                max={control.max}
                className="max-w-xs"
              />
            );
          }
          if (control.kind === 'string') {
            return (
              <Input {...props} {...shared} maxLength={control.maxLength} className="max-w-md" />
            );
          }
          return <Textarea {...props} {...shared} rows={4} className="max-w-md font-mono" />;
        }}
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        {editable ? (
          <>
            <SubmitButton busy={save.isPending} disabled={!dirty || parsed === undefined}>
              {t('common:actions.save')}
            </SubmitButton>
            {!setting.isDefault ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={save.isPending}
                onClick={() => submit(setting.defaultValue)}
              >
                {t('actions.reset')}
              </Button>
            ) : null}
          </>
        ) : null}
        {meta}
      </div>
    </form>
  );
}
