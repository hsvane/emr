import { describe, expect, it } from 'vitest';

import { moveItem, stationCodeOf } from '../src/features/rounds/station-logic';

describe('moveItem', () => {
  it('moves an item and ignores out-of-range moves', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b'], 0, 5)).toEqual(['a', 'b']);
  });
});

describe('stationCodeOf', () => {
  it('builds a safe code and avoids collisions', () => {
    expect(stationCodeOf('Trabajo social', [])).toBe('custom_trabajo_social');
    expect(stationCodeOf('Odontología', ['custom_odontologia'])).toBe('custom_odontologia_2');
    expect(stationCodeOf('???', [])).toBe('custom_station');
  });
});
