/** Tenant date formats, the date picker and the settings tabs (spec §16.5). */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { DatePicker } from '@/components/date-picker';
import { tabOfGroup, tabsOf } from '@/features/settings/schema';
import { setDisplayFormats, setTimezone, useFormatters, wallPrinters } from '@/lib/format';

afterEach(() => {
  act(() => {
    setDisplayFormats(undefined);
    setTimezone(undefined);
  });
});

describe('wallPrinters', () => {
  it('prints the configured day/month/year order without shifting the day', () => {
    const at = (dateFormat: Parameters<typeof wallPrinters>[1]['dateFormat']) =>
      wallPrinters('en', { dateFormat, timeFormat: '24h' });
    expect(at('dd/MM/yyyy').date('1950-03-07')).toBe('07/03/1950');
    expect(at('MM/dd/yyyy').date('1950-03-07')).toBe('03/07/1950');
    expect(at('yyyy-MM-dd').date('1950-03-07')).toBe('1950-03-07');
    expect(at('dd.MM.yyyy').dateTime('2026-12-31T18:05')).toBe('31.12.2026 18:05');
    expect(at('dd/MM/yyyy').date('')).toBe('');
  });

  it('switches between 24 and 12 hour clocks', () => {
    const twelve = wallPrinters('en', { dateFormat: 'yyyy-MM-dd', timeFormat: '12h' });
    expect(twelve.time('2026-01-01T18:30')).toMatch(/6:30\s?PM/);
    const day = wallPrinters('en', { dateFormat: 'yyyy-MM-dd', timeFormat: '24h' });
    expect(day.time('2026-01-01T18:30')).toBe('18:30');
  });
});

describe('useFormatters', () => {
  function Probe({ value }: { value: string }) {
    return <span data-testid="out">{useFormatters().date(value)}</span>;
  }

  it('follows the tenant format set from /auth/me', () => {
    act(() => setTimezone('UTC'));
    render(<Probe value="2026-03-07T10:00:00Z" />);
    act(() => setDisplayFormats({ dateFormat: 'dd/MM/yyyy', timeFormat: '24h' }));
    expect(screen.getByTestId('out').textContent).toBe('07/03/2026');
    act(() => setDisplayFormats({ dateFormat: 'yyyy-MM-dd', timeFormat: '24h' }));
    expect(screen.getByTestId('out').textContent).toBe('2026-03-07');
  });
});

describe('DatePicker', () => {
  function Harness({ kind }: { kind?: 'birthdate' }) {
    const [value, setValue] = useState('');
    return (
      <>
        <DatePicker value={value} onChange={setValue} kind={kind} aria-label="date" />
        <output data-testid="value">{value}</output>
      </>
    );
  }

  it('shows the value in the tenant format', () => {
    act(() => setDisplayFormats({ dateFormat: 'dd/MM/yyyy', timeFormat: '24h' }));
    render(<DatePicker value="2026-03-07" onChange={() => undefined} aria-label="date" />);
    expect(screen.getByRole('button', { name: 'date' }).textContent).toContain('07/03/2026');
  });

  it('reaches a birth year decades back from the year list', () => {
    render(<Harness kind="birthdate" />);
    fireEvent.click(screen.getByRole('button', { name: 'date' }));
    // A birth date opens on the year grid; the year list jumps straight to any year.
    fireEvent.change(screen.getByLabelText('date_picker.choose_year'), {
      target: { value: '1950' },
    });
    fireEvent.click(screen.getByRole('button', { name: '7' }));
    expect(screen.getByTestId('value').textContent).toMatch(/^1950-\d{2}-07$/);
  });

  it('does not offer days after today for a birth date', () => {
    render(<Harness kind="birthdate" />);
    fireEvent.click(screen.getByRole('button', { name: 'date' }));
    const year = String(new Date().getFullYear() + 1);
    const options = [
      ...screen.getByLabelText('date_picker.choose_year').querySelectorAll('option'),
    ];
    expect(options.map((o) => o.textContent)).not.toContain(year);
  });
});

describe('settings tabs', () => {
  it('groups related registry groups and keeps unknown ones visible', () => {
    expect(tabOfGroup('inbox')).toBe('messaging');
    expect(tabOfGroup('publishing')).toBe('messaging');
    expect(tabOfGroup('ai')).toBe('ai');
    expect(tabOfGroup('something_new')).toBe('system');
    expect(tabsOf([{ group: 'ai' }, { group: 'general' }, { group: 'jobs' }])).toEqual([
      'general',
      'ai',
      'system',
    ]);
  });
});
