/**
 * Task parameters editor: a JSON textarea with the task type's parameter schema shown as a hint.
 * The API validates the params against the schema on submit; the panel only checks the syntax.
 */
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils';

function describeSchema(schema: unknown): string {
  if (!schema || typeof schema !== 'object') return '';
  const properties = (schema as { properties?: Record<string, unknown> }).properties;
  if (!properties) return '';
  const required = new Set((schema as { required?: string[] }).required ?? []);
  return Object.entries(properties)
    .map(([name, definition]) => {
      const def = definition as {
        type?: string;
        format?: string;
        enum?: unknown[];
        default?: unknown;
      };
      const type = def.enum ? def.enum.map(String).join('|') : (def.format ?? def.type ?? 'any');
      const suffix = required.has(name) ? '' : '?';
      const fallback = def.default !== undefined ? ` = ${JSON.stringify(def.default)}` : '';
      return `${name}${suffix}: ${type}${fallback}`;
    })
    .join('\n');
}

export function ParamsEditor({
  schema,
  value,
  onChange,
  className,
  ...props
}: {
  schema: unknown;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  id?: string;
  'aria-describedby'?: string | undefined;
  'aria-invalid'?: boolean;
}) {
  const { t } = useTranslation('jobs');
  const description = describeSchema(schema);
  return (
    <div className="space-y-1">
      <textarea
        {...props}
        className={cn(
          'min-h-24 w-full rounded-md border bg-background px-3 py-2 font-mono text-sm',
          className,
        )}
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={t('task.params_json')}
      />
      {description ? (
        <pre className="whitespace-pre-wrap text-xs text-muted-foreground">{description}</pre>
      ) : null}
    </div>
  );
}
