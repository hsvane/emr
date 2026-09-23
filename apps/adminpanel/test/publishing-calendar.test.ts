import { describe, expect, it } from 'vitest';

import { dayKey, postInstant, shiftAnchor, visibleDays } from '../src/features/publishing/calendar';

describe('publishing calendar helpers', () => {
  it('shows six full weeks for a month, starting on Monday for es and Sunday for en-US', () => {
    const es = visibleDays('2026-09-15', 'month', 'es');
    expect(es).toHaveLength(42);
    expect(es[0]).toBe('2026-08-31'); // Monday before 1 September
    expect(es[41]).toBe('2026-10-11');

    const us = visibleDays('2026-09-15', 'month', 'en-US');
    expect(us[0]).toBe('2026-08-30'); // Sunday before 1 September
    expect(us).toHaveLength(42);
  });

  it('shows the week around the anchor', () => {
    expect(visibleDays('2026-09-16', 'week', 'es')).toEqual([
      '2026-09-14',
      '2026-09-15',
      '2026-09-16',
      '2026-09-17',
      '2026-09-18',
      '2026-09-19',
      '2026-09-20',
    ]);
    expect(visibleDays('2026-09-16', 'week', 'en-US')[0]).toBe('2026-09-13');
  });

  it('shifts by whole months and weeks, clamping to the first of the month', () => {
    expect(shiftAnchor('2026-01-31', 'month', 1)).toBe('2026-02-01');
    expect(shiftAnchor('2026-01-15', 'month', -1)).toBe('2025-12-01');
    expect(shiftAnchor('2026-12-30', 'week', 1)).toBe('2027-01-06');
  });

  it('assigns a post to the day of the publishing time zone, not UTC', () => {
    expect(dayKey('2026-09-21T23:30:00.000Z', 'Europe/Madrid')).toBe('2026-09-22');
    expect(dayKey('2026-09-21T23:30:00.000Z', 'America/New_York')).toBe('2026-09-21');
    expect(dayKey(new Date('2026-09-21T03:00:00.000Z'), 'UTC')).toBe('2026-09-21');
  });

  it('places a post on its scheduled time, else its creation time', () => {
    const base = {
      id: 'p',
      media: [],
      status: 'draft' as const,
      targets: [],
      updatedAt: '2026-09-01T00:00:00.000Z',
    };
    expect(
      postInstant({
        ...base,
        createdAt: '2026-09-01T00:00:00.000Z',
        scheduledAt: '2026-09-10T08:00:00.000Z',
      }),
    ).toBe('2026-09-10T08:00:00.000Z');
    expect(postInstant({ ...base, createdAt: '2026-09-01T00:00:00.000Z' })).toBe(
      '2026-09-01T00:00:00.000Z',
    );
  });
});
