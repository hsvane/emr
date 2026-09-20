import { describe, expect, it, vi } from 'vitest';

import { createNavigationClock } from '@/lib/navigation-clock';
import { PagePerfRecorder, type ClientPerfReport } from '@/lib/page-perf';

function recorder(maxPending?: number) {
  const sent: ClientPerfReport[] = [];
  const send = vi.fn(async (report: ClientPerfReport) => {
    sent.push(report);
  });
  const instance = new PagePerfRecorder({
    release: '1.0.0',
    send,
    ...(maxPending === undefined ? {} : { maxPending }),
  });
  return { instance, send, sent };
}

describe('PagePerfRecorder', () => {
  it('holds measurements until the threshold is known, then reports the slow ones', () => {
    const { instance, sent } = recorder();
    instance.record({ page: '/', phase: 'render', durationMs: 120.4 });
    instance.record({ page: '/', phase: 'data', durationMs: 20 });
    expect(sent).toHaveLength(0);
    instance.setThreshold(100);
    expect(sent).toEqual([
      { page: '/', phase: 'render', durationMs: 120, thresholdMs: 100, release: '1.0.0' },
    ]);
  });

  it('discards everything when the threshold is 0', () => {
    const { instance, send } = recorder();
    instance.record({ page: '/', phase: 'render', durationMs: 5000 });
    instance.setThreshold(0);
    instance.record({ page: '/', phase: 'data', durationMs: 5000 });
    expect(send).not.toHaveBeenCalled();
  });

  it('reports immediately once the threshold is set and keeps the url', () => {
    const { instance, sent } = recorder();
    instance.setThreshold(10);
    instance.record({
      page: '/users/:id',
      phase: 'navigation',
      durationMs: 11,
      url: 'http://p/u/1',
    });
    expect(sent[0]).toMatchObject({ page: '/users/:id', phase: 'navigation', url: 'http://p/u/1' });
  });

  it('bounds the pending buffer', () => {
    const { instance, sent } = recorder(2);
    instance.record({ page: '/a', phase: 'render', durationMs: 50 });
    instance.record({ page: '/b', phase: 'render', durationMs: 50 });
    instance.record({ page: '/c', phase: 'render', durationMs: 50 });
    instance.setThreshold(1);
    expect(sent.map((report) => report.page)).toEqual(['/b', '/c']);
  });

  it('swallows send failures', () => {
    const instance = new PagePerfRecorder({
      release: '1',
      send: () => Promise.reject(new Error('offline')),
    });
    instance.setThreshold(1);
    expect(() => instance.record({ page: '/', phase: 'render', durationMs: 2 })).not.toThrow();
  });
});

describe('createNavigationClock', () => {
  it('marks each key once and forgets the oldest', () => {
    let now = 0;
    const clock = createNavigationClock(() => now);
    clock.mark('a');
    now = 5;
    clock.mark('a');
    expect(clock.startedAt('a')).toBe(0);
    for (let index = 0; index < 8; index += 1) clock.mark(`k${index}`);
    expect(clock.startedAt('a')).toBeUndefined();
    expect(clock.startedAt('k7')).toBe(5);
  });
});
