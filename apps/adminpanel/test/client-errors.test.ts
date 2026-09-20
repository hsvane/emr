import { describe, expect, it, vi } from 'vitest';

import {
  createClientErrorReporter,
  describeError,
  type ClientErrorReport,
} from '@/lib/client-errors';

function reporter(overrides: { enabled?: boolean; budget?: number } = {}) {
  const sent: ClientErrorReport[] = [];
  const send = vi.fn(async (report: ClientErrorReport) => {
    sent.push(report);
  });
  const instance = createClientErrorReporter({
    enabled: overrides.enabled ?? true,
    release: '1.0.0',
    locale: () => 'es',
    send,
    ...(overrides.budget === undefined ? {} : { budget: overrides.budget }),
  });
  return { instance, send, sent };
}

describe('describeError', () => {
  it('handles errors, strings and arbitrary values', () => {
    const error = new Error('boom');
    expect(describeError(error)).toEqual({ message: 'boom', stack: error.stack });
    expect(describeError('plain')).toEqual({ message: 'plain' });
    expect(describeError({ code: 1 })).toEqual({ message: '{"code":1}' });
    expect(describeError(undefined)).toEqual({ message: 'undefined' });
  });
});

describe('createClientErrorReporter', () => {
  it('posts the §16.4 payload', () => {
    const { instance, sent } = reporter();
    instance.report(new Error('boom'), { url: 'http://panel/x' });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      message: 'boom',
      url: 'http://panel/x',
      locale: 'es',
      release: '1.0.0',
    });
    expect(sent[0]?.stack).toContain('boom');
    expect(sent[0]?.userAgent).toBe(navigator.userAgent);
  });

  it('deduplicates identical errors and honours the budget', () => {
    const { instance, send } = reporter({ budget: 2 });
    instance.report('same');
    instance.report('same');
    expect(send).toHaveBeenCalledTimes(1);
    instance.report('other');
    instance.report('third');
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('does nothing when disabled', () => {
    const { instance, send } = reporter({ enabled: false });
    instance.report(new Error('boom'));
    expect(send).not.toHaveBeenCalled();
  });

  it('truncates oversized messages and stacks', () => {
    const { instance, sent } = reporter();
    const error = new Error('m'.repeat(3000));
    error.stack = 's'.repeat(30_000);
    instance.report(error);
    expect(sent[0]?.message).toHaveLength(2000);
    expect(sent[0]?.stack).toHaveLength(20_000);
  });

  it('swallows send failures', () => {
    const send = vi.fn(() => Promise.reject(new Error('offline')));
    const instance = createClientErrorReporter({
      enabled: true,
      release: '1',
      locale: () => 'en',
      send,
    });
    expect(() => instance.report('x')).not.toThrow();
  });

  it('installs window listeners and removes them on uninstall', () => {
    const { instance, sent } = reporter();
    const uninstall = instance.install(window);
    window.dispatchEvent(
      new ErrorEvent('error', { error: new Error('uncaught'), message: 'uncaught' }),
    );
    window.dispatchEvent(
      new PromiseRejectionEvent('unhandledrejection', {
        promise: Promise.resolve(),
        reason: new Error('rejected'),
      }),
    );
    expect(sent.map((report) => report.message)).toEqual(['uncaught', 'rejected']);
    uninstall();
    window.dispatchEvent(new ErrorEvent('error', { message: 'after' }));
    expect(sent).toHaveLength(2);
  });
});
