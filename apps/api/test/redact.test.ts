import pino from 'pino';
import { describe, expect, it } from 'vitest';

import { captureStream } from './helpers.js';
import { createLoggers } from '../src/logging/logger.js';
import { CENSOR, isSecretKey, maskSecrets } from '../src/logging/redact.js';

describe('redaction', () => {
  it('recognises secret-looking keys but not identifiers', () => {
    expect(isSecretKey('password')).toBe(true);
    expect(isSecretKey('DB_URL_ENC')).toBe(true);
    expect(isSecretKey('apiToken')).toBe(true);
    expect(isSecretKey('keyId')).toBe(false);
    expect(isSecretKey('kid')).toBe(false);
    expect(isSecretKey('username')).toBe(false);
  });

  it('masks nested secrets and leaves the rest untouched', () => {
    const input = {
      user: 'ana',
      password: 'hunter2',
      nested: { token: 'abc', list: [{ secret: 'x' }, 'plain'] },
      empty: { password: '' },
    };
    expect(maskSecrets(input)).toEqual({
      user: 'ana',
      password: CENSOR,
      nested: { token: CENSOR, list: [{ secret: CENSOR }, 'plain'] },
      empty: { password: '' },
    });
    const clean = { a: 1, b: { c: 'd' } };
    expect(maskSecrets(clean)).toBe(clean);
  });

  it('keeps numeric token counts and masks a token stored under the same names', () => {
    const counts = { inputTokens: 40, outputTokens: 20, tokens: 60, thresholdTokens: 8000 };
    expect(maskSecrets(counts)).toBe(counts);
    expect(maskSecrets({ tokens: 'sk-live-1', inputTokens: '40' })).toEqual({
      tokens: CENSOR,
      inputTokens: CENSOR,
    });
  });

  it('never writes secrets to a log stream', async () => {
    const out = captureStream();
    const loggers = await createLoggers({
      service: 'api',
      env: 'test',
      release: 'test',
      level: 'info',
      logDir: '',
      pretty: false,
      rotate: { maxSizeMb: 1, maxFiles: 1 },
      perfEnabled: false,
      stdout: out,
      files: false,
    });
    loggers.logger.info(
      {
        headers: { authorization: 'Bearer x', accept: 'json' },
        apiKey: 'k',
        payload: { dsn: 'pg://' },
      },
      'hello',
    );
    await loggers.close();
    const line = out.lines[0];
    expect(line).toMatchObject({
      msg: 'hello',
      service: 'api',
      headers: { authorization: CENSOR, accept: 'json' },
      apiKey: CENSOR,
      payload: { dsn: CENSOR },
    });
    expect(JSON.stringify(line)).not.toMatch(/Bearer x|pg:\/\//);
    expect(typeof line?.time).toBe('string');
    expect(line?.level).toBe('info');
  });

  it('keeps error serialization intact', () => {
    const log = pino(
      { formatters: { log: maskSecrets }, serializers: { err: pino.stdSerializers.err } },
      captureStream(),
    );
    expect(() => log.error({ err: new Error('boom'), token: 't' }, 'x')).not.toThrow();
  });
});
