/** Fields of a next step (what, specialty, due date) shared by the step, hold and replacement forms. */
import { useTranslation } from 'react-i18next';

import type { NextStepBody } from '@mjolnir/schemas';

import { DatePicker } from '@/components/date-picker';
import { Field } from '@/components/form';
import { Input, Select } from '@/components/ui/input';

import { controlClass, useCatalog } from './shared';

export interface StepDraft {
  what: string;
  specialtyCode: string;
  dueDate: string;
}

export const emptyStep = (specialtyCode = ''): StepDraft => ({
  what: '',
  specialtyCode,
  dueDate: '',
});

export function stepValid(draft: StepDraft): boolean {
  return draft.what.trim() !== '' && draft.specialtyCode !== '';
}

export function stepBody(draft: StepDraft): NextStepBody {
  return {
    what: draft.what.trim(),
    specialtyCode: draft.specialtyCode,
    assigneeType: 'unassigned',
    ...(draft.dueDate ? { dueDate: draft.dueDate } : {}),
  };
}

export function NextStepFields({
  value,
  onChange,
  organizationId,
}: {
  value: StepDraft;
  onChange: (next: StepDraft) => void;
  organizationId: string;
}) {
  const { t } = useTranslation('chart');
  const specialty = useCatalog('specialty', organizationId);
  return (
    <>
      <Field label={t('step_what')}>
        {(props) => (
          <Input
            {...props}
            className={controlClass}
            maxLength={300}
            value={value.what}
            onChange={(event) => onChange({ ...value, what: event.target.value })}
          />
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('step_specialty')}>
          {(props) => (
            <Select
              {...props}
              className={controlClass}
              value={value.specialtyCode}
              onChange={(event) => onChange({ ...value, specialtyCode: event.target.value })}
            >
              <option value="">{t('choose')}</option>
              {specialty.entries.map((entry) => (
                <option key={entry.code} value={entry.code}>
                  {specialty.label(entry.code)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('step_due')}>
          {(props) => (
            <DatePicker
              id={props.id}
              mode="date"
              value={value.dueDate}
              onChange={(dueDate) => onChange({ ...value, dueDate })}
            />
          )}
        </Field>
      </div>
    </>
  );
}
