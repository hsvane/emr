import { describe, expect, it } from 'vitest';

import {
  ageGroup,
  ageOn,
  canTransition,
  caseDuration,
  computeSchedule,
  isMinor,
  isOptOut,
  pickVariant,
  protocolState,
  renderTemplate,
  sendDelayMs,
  unknownTemplateVariables,
} from '../src/emr-logic.js';

describe('age', () => {
  it('computes calendar age and groups', () => {
    expect(ageOn('2026-05-30', '2026-11-30')).toMatchObject({ years: 0, months: 6, days: 0 });
    expect(ageOn('2017-01-31', '2026-11-30')).toMatchObject({ years: 9, months: 9 });
    expect(ageGroup(ageOn('2026-11-10', '2026-11-30'))).toBe('newborn');
    expect(ageGroup(ageOn('2026-05-30', '2026-11-30'))).toBe('infant');
    expect(ageGroup(ageOn('2017-01-31', '2026-11-30'))).toBe('child');
    expect(ageGroup(ageOn('2012-01-01', '2026-11-30'))).toBe('adolescent');
    expect(ageGroup(ageOn('2008-11-30', '2026-11-30'))).toBe('adult');
  });

  it('turns 18 exactly on the birthday', () => {
    expect(isMinor('2008-12-01', '2026-11-30')).toBe(true);
    expect(isMinor('2008-11-30', '2026-11-30')).toBe(false);
  });
});

describe('candidacy transitions', () => {
  it('allows the program path and refuses skipping to operated', () => {
    expect(canTransition('candidate', 'on_hold')).toBe(true);
    expect(canTransition('on_hold', 'ready')).toBe(true);
    expect(canTransition('ready', 'scheduled')).toBe(true);
    expect(canTransition('scheduled', 'operated')).toBe(true);
    expect(canTransition('candidate', 'operated')).toBe(false);
    expect(canTransition('on_hold', 'scheduled')).toBe(false);
  });
});

describe('computeSchedule', () => {
  it('follows the product example: 30 + 10 + 60 + 10 → third case at +1 h 50', () => {
    const result = computeSchedule(
      [
        { id: 'a', durationMinutes: 30 },
        { id: 'b', durationMinutes: 60 },
        { id: 'c', durationMinutes: 90 },
      ],
      { firstCaseTime: '08:00', closeTime: '17:00', turnoverMinutes: 10 },
    );
    expect(result.map((item) => item.start)).toEqual(['08:00', '08:40', '09:50']);
    expect(result[2]).toMatchObject({ end: '11:20', overrun: false });
  });

  it('flags a table that ends after close time', () => {
    const result = computeSchedule([{ id: 'a', durationMinutes: 120 }], {
      firstCaseTime: '16:00',
      closeTime: '17:00',
      turnoverMinutes: 10,
    });
    expect(result[0]?.overrun).toBe(true);
  });

  it('sums procedures, add-ons may be zero', () => {
    expect(caseDuration([90, 0])).toBe(90);
  });
});

describe('WhatsApp', () => {
  it('renders variables and keeps unknown ones', () => {
    expect(
      renderTemplate('Hola {guardian}, {patient} el {date} a las {time} en {hospital} {x}', {
        guardian: 'Rosa',
        patient: 'Mateo',
        date: '17/01',
        time: '08:00',
        hospital: 'Hospital Japonés',
      }),
    ).toBe('Hola Rosa, Mateo el 17/01 a las 08:00 en Hospital Japonés {x}');
    expect(unknownTemplateVariables('{patient} {foo} {foo}')).toEqual(['foo']);
  });

  it('detects BAJA in any case, with accents or punctuation', () => {
    expect(isOptOut(' baja ')).toBe(true);
    expect(isOptOut('Bája!')).toBe(true);
    expect(isOptOut('dar de baja por favor')).toBe(false);
  });

  it('spaces messages to respect N per X seconds plus jitter', () => {
    const options = { rateMessages: 3, rateSeconds: 10, jitterMinS: 2, jitterMaxS: 8 };
    expect(sendDelayMs(options, () => 0)).toBe(5333);
    expect(sendDelayMs(options, () => 1)).toBe(11333);
    // Never faster than the limit: 3 messages always take at least 10 s.
    expect(3 * sendDelayMs(options, () => 0)).toBeGreaterThanOrEqual(10_000);
  });

  it('rotates variants', () => {
    expect([0, 1, 2, 3].map((i) => pickVariant(['a', 'b', 'c'], i))).toEqual(['a', 'b', 'c', 'a']);
  });
});

describe('protocolState', () => {
  const palate = { stepCode: 'palatoplasty', ageFromMonths: 9, ageToMonths: 18 };
  it('classifies the window', () => {
    expect(protocolState(palate, 6)).toBe('future');
    expect(protocolState(palate, 7)).toBe('upcoming');
    expect(protocolState(palate, 11)).toBe('due');
    expect(protocolState(palate, 19)).toBe('overdue');
  });
});
