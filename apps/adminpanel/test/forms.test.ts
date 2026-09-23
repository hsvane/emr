/** The TypeBox form resolver (spec §16.3): same rules as the API, messages from the catalog. */
import { Type } from '@sinclair/typebox';
import { describe, expect, it, vi } from 'vitest';

import { CreateInvitationBody, LoginBody } from '@mjolnir/schemas';

import { ApiError } from '@/lib/api';

vi.mock('@/i18n', () => {
  const messages: Record<string, string> = {
    'validation:invalid': 'Invalid value',
    'validation:required': 'This field is required',
    'validation:format': 'Must be a valid {format}',
    'validation:minLength': 'Must be at least {limit} characters',
    'validation:maxLength': 'Must be at most {limit} characters',
    'validation:enum': 'Must be one of: {allowedValues}',
    'validation:minimum': 'Must be at least {limit}',
  };
  return {
    i18n: {
      exists: (key: string) => key in messages,
      t: (key: string) => messages[key] ?? key,
    },
  };
});

const { applyServerErrors, typeboxResolver, validate } = await import('@/lib/forms');

describe('validate', () => {
  it('reports required, then format, one error per field', () => {
    expect(validate(LoginBody, { email: '', password: '' })).toEqual([
      { field: 'email', code: 'required', params: {} },
      { field: 'password', code: 'required', params: {} },
    ]);
    expect(validate(LoginBody, { email: 'nope', password: 'x' })).toEqual([
      { field: 'email', code: 'format', params: { format: 'email' } },
    ]);
    expect(validate(LoginBody, { email: 'a@b.co', password: 'x' })).toEqual([]);
  });

  it('maps the numeric and enum keywords with their params', () => {
    const schema = Type.Object({
      count: Type.Integer({ minimum: 1 }),
      kind: Type.Union([Type.Literal('a'), Type.Literal('b')]),
      name: Type.String({ minLength: 2, maxLength: 3 }),
    });
    expect(validate(schema, { count: 0, kind: 'c', name: 'abcd' })).toEqual([
      { field: 'count', code: 'minimum', params: { limit: 1 } },
      { field: 'kind', code: 'enum', params: { allowedValues: 'a, b' } },
      { field: 'name', code: 'maxLength', params: { limit: 3 } },
    ]);
    expect(validate(CreateInvitationBody, { email: 'a@b.co', roleId: 'not-a-uuid' })).toEqual([
      { field: 'roleId', code: 'format', params: { format: 'uuid' } },
    ]);
  });
});

describe('typeboxResolver', () => {
  it('returns translated messages and the cleaned values', async () => {
    const resolver = typeboxResolver<{ email: string; password: string }>(LoginBody);
    const bad = await resolver({ email: 'x', password: '' }, undefined, {
      fields: {},
      shouldUseNativeValidation: false,
    });
    expect(bad.errors).toEqual({
      email: { type: 'format', message: 'Must be a valid email' },
      password: { type: 'required', message: 'This field is required' },
    });
    const schema = Type.Object({
      name: Type.String(),
      note: Type.Optional(Type.String({ minLength: 3 })),
    });
    const optional = typeboxResolver<{ name: string; note: string }>(schema);
    const ok = await optional({ name: 'n', note: '' }, undefined, {
      fields: {},
      shouldUseNativeValidation: false,
    });
    expect(ok).toEqual({ values: { name: 'n' }, errors: {} });
  });
});

describe('applyServerErrors', () => {
  it('sets one server error per field of a Problem Details response', () => {
    const setError = vi.fn();
    const error = new ApiError({
      type: 'about:blank',
      code: 'validation_failed',
      title: 'Validation failed',
      status: 422,
      requestId: 'r1',
      errors: [
        { path: '/body/email', code: 'format', message: 'Must be a valid email' },
        { path: '/body/email', code: 'maxLength', message: 'Too long' },
        { path: '/body/roleId', code: 'format', message: 'Must be a valid uuid' },
      ],
    });
    expect(applyServerErrors(setError, error)).toBe(true);
    expect(setError).toHaveBeenCalledTimes(2);
    expect(setError).toHaveBeenCalledWith('email', {
      type: 'server',
      message: 'Must be a valid email',
    });
    expect(applyServerErrors(setError, new Error('offline'))).toBe(false);
  });
});
