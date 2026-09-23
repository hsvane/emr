/**
 * Schedule helpers and the three-layer cron resolution (spec §12.6): expression and time-zone
 * validation, next-run computation across a DST change, the minimum-interval guardrail,
 * catch-up once, and `effectiveCron` (code < platform < tenant, platform disable wins).
 */
import { describe, expect, it } from 'vitest';

import type { CronDefinition } from '../src/lib/jobs-registry.js';
import {
  ScheduleValidationError,
  assertSchedule,
  assertTenantSchedule,
  isValidTimezone,
  minIntervalMinutes,
  missedRuns,
  nextRun,
  nextRuns,
} from '../src/lib/schedule.js';
import type { CronOverrideRow, CronScheduleRow } from '../src/modules/jobs/repository.js';
import { effectiveCron } from '../src/modules/jobs/service.js';

const at = (value: string) => new Date(value);

function codeOf(fn: () => void): string {
  try {
    fn();
  } catch (error) {
    if (error instanceof ScheduleValidationError) return error.code;
    throw error;
  }
  return 'ok';
}

describe('schedule validation', () => {
  it('accepts five-field expressions and the day aliases', () => {
    expect(() => assertSchedule('0 5 * * *', 'UTC')).not.toThrow();
    expect(() => assertSchedule('*/15 * * * 1-5', 'Europe/Madrid')).not.toThrow();
    expect(() => assertSchedule('@daily', 'UTC')).not.toThrow();
    expect(() => assertSchedule('@weekly', 'UTC')).not.toThrow();
  });

  it('rejects seconds, garbage and unknown aliases', () => {
    for (const bad of ['* * * * * *', '0 5 * *', 'every day', '@minutely', '99 99 * * *']) {
      expect(codeOf(() => assertSchedule(bad, 'UTC'))).toBe('invalid_cron_expression');
    }
  });

  it('rejects unknown time zones', () => {
    expect(isValidTimezone('America/Bogota')).toBe(true);
    expect(isValidTimezone('Mars/Olympus')).toBe(false);
    expect(codeOf(() => assertSchedule('0 5 * * *', 'Mars/Olympus'))).toBe('invalid_timezone');
  });
});

describe('next runs', () => {
  it('computes occurrences strictly after the starting point in the zone', () => {
    const runs = nextRuns('0 5 * * *', 'UTC', at('2026-03-01T05:00:00.000Z'), 3);
    expect(runs.map((d) => d.toISOString())).toEqual([
      '2026-03-02T05:00:00.000Z',
      '2026-03-03T05:00:00.000Z',
      '2026-03-04T05:00:00.000Z',
    ]);
  });

  it('keeps the local wall-clock time across a DST change', () => {
    // Madrid moves from UTC+1 to UTC+2 on 2026-03-29.
    const runs = nextRuns('0 6 * * *', 'Europe/Madrid', at('2026-03-28T00:00:00.000Z'), 2);
    expect(runs.map((d) => d.toISOString())).toEqual([
      '2026-03-28T05:00:00.000Z',
      '2026-03-29T04:00:00.000Z',
    ]);
  });

  it('rejects impossible dates instead of looping forever', () => {
    expect(codeOf(() => nextRun('0 0 30 2 *', 'UTC', at('2026-01-01T00:00:00.000Z')))).toBe(
      'invalid_cron_expression',
    );
    expect(nextRun('@yearly', 'UTC', at('2026-01-01T00:00:00.000Z'))?.toISOString()).toBe(
      '2027-01-01T00:00:00.000Z',
    );
  });
});

describe('minimum interval guardrail', () => {
  it('measures the smallest gap between occurrences', () => {
    expect(minIntervalMinutes('*/5 * * * *', 'UTC')).toBe(5);
    expect(minIntervalMinutes('0 5 * * *', 'UTC')).toBe(24 * 60);
    expect(minIntervalMinutes('0 0 1 1 *', 'UTC')).toBeGreaterThanOrEqual(365 * 24 * 60);
  });

  it('rejects tenant schedules under the floor and accepts the rest', () => {
    expect(codeOf(() => assertTenantSchedule('*/5 * * * *', 'UTC', 15))).toBe(
      'cron_interval_too_short',
    );
    expect(codeOf(() => assertTenantSchedule('*/15 * * * *', 'UTC', 15))).toBe('ok');
    expect(codeOf(() => assertTenantSchedule('0 */6 * * *', 'UTC', 60))).toBe('ok');
  });
});

describe('missed runs', () => {
  it('lists the slots skipped while the scheduler was down', () => {
    const missed = missedRuns(
      '0 * * * *',
      'UTC',
      at('2026-01-01T00:30:00.000Z'),
      at('2026-01-01T03:10:00.000Z'),
    );
    expect(missed.map((d) => d.toISOString())).toEqual([
      '2026-01-01T01:00:00.000Z',
      '2026-01-01T02:00:00.000Z',
      '2026-01-01T03:00:00.000Z',
    ]);
    expect(
      missedRuns(
        '0 * * * *',
        'UTC',
        at('2026-01-01T00:30:00.000Z'),
        at('2026-01-01T00:40:00.000Z'),
      ),
    ).toEqual([]);
  });
});

describe('effectiveCron', () => {
  const definition: CronDefinition = {
    key: 'files.purge',
    scope: 'tenant',
    queue: 'maintenance',
    schedule: '0 4 * * *',
    configurable: true,
    tenantAdjustable: true,
    description: 'test',
    handler: async () => {},
  };
  const platformRow = (patch: Partial<CronScheduleRow> = {}): CronScheduleRow => ({
    key: definition.key,
    scope: 'tenant',
    enabled: true,
    schedule: null,
    timezone: 'UTC',
    tenantAdjustable: true,
    orphaned: false,
    nextRunAt: null,
    lastRunAt: null,
    updatedBy: null,
    updatedAt: at('2026-01-01T00:00:00.000Z'),
    ...patch,
  });
  const overrideRow = (patch: Partial<CronOverrideRow> = {}): CronOverrideRow => ({
    key: definition.key,
    enabled: true,
    schedule: null,
    timezone: null,
    nextRunAt: null,
    updatedBy: null,
    updatedAt: at('2026-01-01T00:00:00.000Z'),
    ...patch,
  });

  it('falls back to the code values without rows', () => {
    const effective = effectiveCron(definition, null, null, 'America/Bogota');
    expect(effective).toMatchObject({
      enabled: true,
      schedule: '0 4 * * *',
      timezone: 'UTC',
      source: 'code',
      tenantAdjustable: true,
    });
  });

  it('applies the platform layer and reports it as the source', () => {
    const effective = effectiveCron(
      definition,
      platformRow({ schedule: '0 3 * * *' }),
      null,
      'UTC',
    );
    expect(effective).toMatchObject({ schedule: '0 3 * * *', source: 'platform' });
    expect(effective.defaults.schedule).toBe('0 3 * * *');
    // A platform row that matches the code exactly is not "applied".
    expect(effectiveCron(definition, platformRow(), null, 'UTC').source).toBe('code');
  });

  it('lets a tenant exclude the cron or run its own schedule in its zone', () => {
    expect(
      effectiveCron(definition, platformRow(), overrideRow({ enabled: false }), 'UTC'),
    ).toMatchObject({ enabled: false, source: 'tenant' });
    const custom = effectiveCron(
      definition,
      platformRow(),
      overrideRow({ schedule: '0 6 * * 1' }),
      'America/Bogota',
    );
    expect(custom).toMatchObject({
      enabled: true,
      schedule: '0 6 * * 1',
      timezone: 'America/Bogota',
      source: 'tenant',
    });
    // An explicit zone on the override wins over the tenant default.
    expect(
      effectiveCron(
        definition,
        platformRow(),
        overrideRow({ schedule: '0 6 * * 1', timezone: 'Europe/Madrid' }),
        'America/Bogota',
      ).timezone,
    ).toBe('Europe/Madrid');
  });

  it('platform disable and platform lock win over the tenant', () => {
    const disabled = effectiveCron(
      definition,
      platformRow({ enabled: false }),
      overrideRow({ schedule: '0 6 * * 1' }),
      'UTC',
    );
    expect(disabled.enabled).toBe(false);
    const locked = effectiveCron(
      definition,
      platformRow({ tenantAdjustable: false }),
      overrideRow({ schedule: '0 6 * * 1' }),
      'UTC',
    );
    expect(locked).toMatchObject({
      schedule: '0 4 * * *',
      source: 'code',
      tenantAdjustable: false,
    });
  });

  it('ignores overrides on platform crons and non-adjustable definitions', () => {
    const platformOnly: CronDefinition = {
      ...definition,
      key: 'tenant.schema_check',
      scope: 'platform',
    };
    expect(effectiveCron(platformOnly, null, overrideRow({ enabled: false }), 'UTC').enabled).toBe(
      true,
    );
    const frozen: CronDefinition = { ...definition, tenantAdjustable: false };
    expect(effectiveCron(frozen, null, overrideRow({ enabled: false }), 'UTC')).toMatchObject({
      enabled: true,
      source: 'code',
      tenantAdjustable: false,
    });
  });
});
