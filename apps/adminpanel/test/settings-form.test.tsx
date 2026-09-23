/** The generated settings form (spec §11.4): controls from the schema, secrets, saves per key. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { Setting } from '@/features/settings/api';
import { controlOf, fromText, toText } from '@/features/settings/schema';
import { SettingsForm } from '@/features/settings/settings-form';

function setting(partial: Partial<Setting> & Pick<Setting, 'key' | 'schema' | 'value'>): Setting {
  return {
    scope: 'tenant',
    group: partial.key.split('.')[0] ?? 'general',
    permission: 'settings.write',
    secret: false,
    readonly: false,
    restartRequired: false,
    isDefault: true,
    canWrite: true,
    defaultValue: partial.value,
    updatedAt: null,
    updatedBy: null,
    ...partial,
  };
}

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('controlOf', () => {
  it('maps the registry schemas to controls', () => {
    expect(controlOf({ type: 'boolean' })).toEqual({ kind: 'boolean' });
    expect(controlOf({ type: 'integer', minimum: 1, maximum: 9 })).toEqual({
      kind: 'integer',
      min: 1,
      max: 9,
    });
    expect(
      controlOf({
        anyOf: [
          { const: 'a', type: 'string' },
          { const: 'b', type: 'string' },
        ],
      }),
    ).toEqual({ kind: 'enum', options: ['a', 'b'] });
    expect(controlOf({ anyOf: [{ type: 'string' }, { type: 'null' }] })).toMatchObject({
      kind: 'string',
      nullable: true,
    });
    expect(controlOf({ type: 'array', items: { type: 'string' } })).toEqual({ kind: 'list' });
    expect(controlOf({ type: 'object' })).toEqual({ kind: 'map' });
  });

  it('round-trips lists and maps through text', () => {
    const list = controlOf({ type: 'array' });
    expect(fromText(list, toText(list, ['en', 'es']))).toEqual(['en', 'es']);
    const map = controlOf({ type: 'object' });
    expect(fromText(map, 'brand = Marca\n')).toEqual({ brand: 'Marca' });
    expect(fromText(map, 'broken line')).toBeUndefined();
    expect(fromText(controlOf({ type: 'integer' }), 'x')).toBeUndefined();
    expect(fromText(controlOf({ anyOf: [{ type: 'string' }, { type: 'null' }] }), '')).toBeNull();
  });
});

describe('SettingsForm', () => {
  it('renders one group per registry group and saves a changed key', async () => {
    const onSave = vi.fn(async () => ({}));
    render(
      wrap(
        <SettingsForm
          settings={[
            setting({ key: 'general.name', schema: { type: 'string' }, value: 'Mjolnir' }),
            setting({ key: 'files.max_upload_mb', schema: { type: 'integer' }, value: 10 }),
          ]}
          onSave={onSave}
        />,
      ),
    );
    const name = document.querySelector('[data-setting="general.name"] input');
    if (!(name instanceof HTMLInputElement)) throw new Error('name input missing');
    expect(name.value).toBe('Mjolnir');
    fireEvent.change(name, { target: { value: 'Acme' } });
    fireEvent.submit(name.closest('form')!);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('general.name', 'Acme'));

    const size = document.querySelector('[data-setting="files.max_upload_mb"] input');
    if (!(size instanceof HTMLInputElement)) throw new Error('size input missing');
    fireEvent.change(size, { target: { value: '25' } });
    fireEvent.submit(size.closest('form')!);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('files.max_upload_mb', 25));
  });

  it('never shows a secret and replaces it only on demand', async () => {
    const onSave = vi.fn(async () => ({}));
    render(
      wrap(
        <SettingsForm
          settings={[
            setting({
              key: 'email.smtp.password',
              secret: true,
              schema: { anyOf: [{ type: 'string' }, { type: 'null' }] },
              value: '********',
              isDefault: false,
            }),
          ]}
          onSave={onSave}
        />,
      ),
    );
    const row = document.querySelector('[data-setting="email.smtp.password"]')!;
    expect(row.querySelector('input')).toBeNull();
    expect(row.textContent).not.toContain('********');
    fireEvent.click(screen.getByText('actions.replace_secret'));
    const input = row.querySelector('input');
    if (!(input instanceof HTMLInputElement)) throw new Error('secret input missing');
    expect(input.type).toBe('password');
    fireEvent.change(input, { target: { value: 'hunter2' } });
    fireEvent.submit(row as HTMLFormElement);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('email.smtp.password', 'hunter2'));
  });

  it('disables controls the principal cannot write and read-only keys', () => {
    render(
      wrap(
        <SettingsForm
          settings={[
            setting({
              key: 'general.name',
              schema: { type: 'string' },
              value: 'x',
              canWrite: false,
            }),
            setting({
              key: 'email.smtp.verified_at',
              schema: { anyOf: [{ type: 'string' }, { type: 'null' }] },
              value: null,
              readonly: true,
              canWrite: false,
            }),
            setting({ key: 'inbox.auto_assign', schema: { type: 'boolean' }, value: true }),
          ]}
          onSave={async () => ({})}
        />,
      ),
    );
    expect(document.querySelector('[data-setting="general.name"] input')).toHaveProperty(
      'disabled',
      true,
    );
    expect(document.querySelector('[data-setting="email.smtp.verified_at"] input')).toHaveProperty(
      'disabled',
      true,
    );
    expect(
      document.querySelector('[data-setting="general.name"] button[type="submit"]'),
    ).toBeNull();
    const checkbox = document.querySelector('[data-setting="inbox.auto_assign"] [role="checkbox"]');
    expect(checkbox?.getAttribute('aria-checked')).toBe('true');
  });
});
