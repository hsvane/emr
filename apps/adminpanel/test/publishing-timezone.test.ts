import { describe, expect, it } from 'vitest';

import { fromLocalInput, offsetAt, toLocalInput } from '../src/features/publishing/timezone';

describe('publishing timezone helpers', () => {
  it('round-trips a wall-clock time through a zone with DST', () => {
    const instant = fromLocalInput('2026-07-01T10:30', 'Europe/Madrid');
    expect(instant?.toISOString()).toBe('2026-07-01T08:30:00.000Z');
    expect(toLocalInput(instant!, 'Europe/Madrid')).toBe('2026-07-01T10:30');
  });

  it('uses the winter offset outside DST', () => {
    const instant = fromLocalInput('2026-01-15T09:00', 'Europe/Madrid');
    expect(instant?.toISOString()).toBe('2026-01-15T08:00:00.000Z');
  });

  it('handles zones west of UTC and UTC itself', () => {
    expect(fromLocalInput('2026-03-01T20:00', 'America/New_York')?.toISOString()).toBe(
      '2026-03-02T01:00:00.000Z',
    );
    expect(fromLocalInput('2026-03-01T20:00', 'UTC')?.toISOString()).toBe(
      '2026-03-01T20:00:00.000Z',
    );
    expect(offsetAt(new Date('2026-03-01T20:00:00Z'), 'UTC')).toBe(0);
  });

  it('resolves a wall-clock time skipped by a DST gap to an instant after the gap', () => {
    // 2026-03-29 02:30 does not exist in Madrid (clocks jump 02:00 → 03:00).
    const instant = fromLocalInput('2026-03-29T02:30', 'Europe/Madrid');
    expect(instant).toBeDefined();
    expect(toLocalInput(instant!, 'Europe/Madrid')).toBe('2026-03-29T03:30');
  });

  it('rejects malformed input', () => {
    expect(fromLocalInput('nope', 'UTC')).toBeUndefined();
    expect(toLocalInput('nope', 'UTC')).toBe('');
  });
});
