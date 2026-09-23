/**
 * Forms (spec §16.3): every form validates against the same TypeBox schema the API enforces,
 * with messages from the `validation` catalog so the panel says exactly what the API would say.
 * `typeboxResolver` adapts `Value.Errors` to react-hook-form; `applyServerErrors` maps the
 * Problem Details `errors[]` of a 422 back onto the fields.
 */
import { FormatRegistry, type TSchema } from '@sinclair/typebox';
import { Value, ValueErrorType, type ValueError } from '@sinclair/typebox/value';
import type { FieldErrors, FieldValues, Path, Resolver, UseFormSetError } from 'react-hook-form';

import { i18n } from '@/i18n';

import { fieldErrorsOf } from './request.js';

/** The `format`s the shared schemas use, mirroring what Ajv accepts on the API. */
const FORMATS: Record<string, RegExp> = {
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  'date-time': /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/,
  uri: /^[a-z][a-z0-9+.-]*:\S+$/i,
};
for (const [name, pattern] of Object.entries(FORMATS)) {
  if (!FormatRegistry.Has(name)) FormatRegistry.Set(name, (value) => pattern.test(value));
}

export interface FieldError {
  field: string;
  /** Ajv keyword, which is also the `validation` catalog key. */
  code: string;
  params: Record<string, unknown>;
}

/** Translates a TypeBox error into the Ajv keyword the API would report, with its params. */
export function keywordOf(error: ValueError): Pick<FieldError, 'code' | 'params'> {
  const schema = error.schema as Record<string, unknown>;
  switch (error.type) {
    case ValueErrorType.ObjectRequiredProperty:
      return { code: 'required', params: {} };
    case ValueErrorType.StringMinLength:
      return { code: 'minLength', params: { limit: schema.minLength } };
    case ValueErrorType.StringMaxLength:
      return { code: 'maxLength', params: { limit: schema.maxLength } };
    case ValueErrorType.StringPattern:
      return { code: 'pattern', params: {} };
    case ValueErrorType.StringFormat:
    case ValueErrorType.StringFormatUnknown:
      return { code: 'format', params: { format: schema.format } };
    case ValueErrorType.NumberMinimum:
    case ValueErrorType.IntegerMinimum:
      return { code: 'minimum', params: { limit: schema.minimum } };
    case ValueErrorType.NumberMaximum:
    case ValueErrorType.IntegerMaximum:
      return { code: 'maximum', params: { limit: schema.maximum } };
    case ValueErrorType.NumberExclusiveMinimum:
    case ValueErrorType.IntegerExclusiveMinimum:
      return { code: 'exclusiveMinimum', params: { limit: schema.exclusiveMinimum } };
    case ValueErrorType.NumberExclusiveMaximum:
    case ValueErrorType.IntegerExclusiveMaximum:
      return { code: 'exclusiveMaximum', params: { limit: schema.exclusiveMaximum } };
    case ValueErrorType.NumberMultipleOf:
    case ValueErrorType.IntegerMultipleOf:
      return { code: 'multipleOf', params: { multipleOf: schema.multipleOf } };
    case ValueErrorType.ArrayMinItems:
      return { code: 'minItems', params: { limit: schema.minItems } };
    case ValueErrorType.ArrayMaxItems:
      return { code: 'maxItems', params: { limit: schema.maxItems } };
    case ValueErrorType.ArrayUniqueItems:
      return { code: 'uniqueItems', params: {} };
    case ValueErrorType.ObjectMinProperties:
      return { code: 'minProperties', params: { limit: schema.minProperties } };
    case ValueErrorType.ObjectMaxProperties:
      return { code: 'maxProperties', params: { limit: schema.maxProperties } };
    case ValueErrorType.ObjectAdditionalProperties:
      return { code: 'additionalProperties', params: {} };
    case ValueErrorType.Literal:
      return { code: 'const', params: { allowedValue: schema.const } };
    case ValueErrorType.Union: {
      const literals = (schema.anyOf as Record<string, unknown>[] | undefined) ?? [];
      const values = literals.map((member) => member.const).filter((v) => v !== undefined);
      return values.length === literals.length && values.length > 0
        ? { code: 'enum', params: { allowedValues: values.join(', ') } }
        : { code: 'anyOf', params: {} };
    }
    case ValueErrorType.Not:
      return { code: 'not', params: {} };
    default:
      // A wrong primitive (`Expected string`, `Expected boolean`, …) or a shape TypeBox reports
      // at the container level: an empty string in a required field reads as "required" for
      // the user, everything else as a type mismatch.
      if (error.value === '' || error.value === undefined || error.value === null) {
        return { code: 'required', params: {} };
      }
      return {
        code: 'type',
        params: { type: typeof schema.type === 'string' ? schema.type : 'value' },
      };
  }
}

/** `/address/city` → `address.city`, `/items/0` → `items.0` (react-hook-form paths). */
export function fieldOf(path: string): string {
  return path.replace(/^\//, '').replace(/\//g, '.');
}

/** Renders a catalog message; the `validation` catalog uses single-brace `{param}` placeholders. */
export function validationMessage(code: string, params: Record<string, unknown>): string {
  const key = `validation:${code}`;
  const template = i18n.exists(key) ? i18n.t(key) : i18n.t('validation:invalid');
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** Field-level errors for `values` against `schema`, first error per field, in schema order. */
export function validate(schema: TSchema, values: unknown): FieldError[] {
  const out: FieldError[] = [];
  const seen = new Set<string>();
  for (const error of Value.Errors(schema, values)) {
    const field = fieldOf(error.path);
    if (!field || seen.has(field)) continue;
    // An empty string in a required text field: report `required`, not the format/length rule.
    if (error.value === '' && error.type !== ValueErrorType.ObjectRequiredProperty) {
      seen.add(field);
      out.push({ field, code: 'required', params: {} });
      continue;
    }
    seen.add(field);
    out.push({ field, ...keywordOf(error) });
  }
  return out;
}

/** Top-level optional properties left blank are treated as not filled in. */
function withoutBlankOptionals(schema: TSchema, values: FieldValues): Record<string, unknown> {
  const required = new Set((schema.required as string[] | undefined) ?? []);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === '' && !required.has(key) && key in (schema.properties ?? {})) continue;
    out[key] = value;
  }
  return structuredClone(out);
}

/**
 * A react-hook-form resolver over a TypeBox schema. Blank optional strings are dropped before
 * validation so `Type.Optional(Type.String({ format }))` accepts an untouched input, and the
 * submitted values are the cleaned object.
 */
export function typeboxResolver<TFieldValues extends FieldValues>(
  schema: TSchema,
): Resolver<TFieldValues> {
  return (values) => {
    const cleaned = Value.Clean(schema, withoutBlankOptionals(schema, values)) as TFieldValues;
    const errors = validate(schema, cleaned);
    if (errors.length === 0) return { values: cleaned, errors: {} };
    const fieldErrors: Record<string, { type: string; message: string }> = {};
    for (const error of errors) {
      fieldErrors[error.field] = {
        type: error.code,
        message: validationMessage(error.code, error.params),
      };
    }
    return { values: {}, errors: fieldErrors as unknown as FieldErrors<TFieldValues> };
  };
}

/**
 * Puts the field errors of a 422 Problem Details response on the form (`type: 'server'`).
 * Returns `true` when at least one error matched a field, so callers can keep the generic
 * `ErrorAlert` for problems that do not.
 */
export function applyServerErrors<TFieldValues extends FieldValues>(
  setError: UseFormSetError<TFieldValues>,
  error: unknown,
): boolean {
  let applied = false;
  for (const [field, message] of Object.entries(fieldErrorsOf(error))) {
    setError(field as Path<TFieldValues>, { type: 'server', message });
    applied = true;
  }
  return applied;
}
