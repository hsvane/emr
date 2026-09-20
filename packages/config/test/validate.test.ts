import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseMjolnirConfig } from '../src/parse.js';
import { CONFIG_KEYS, keyMeta } from '../src/schema.js';
import { ConfigError, checkSemantic, validateConfig } from '../src/validate.js';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const example = parseMjolnirConfig(readFileSync(resolve(ROOT, 'mjolnir.config.example'), 'utf8'));

const KEY_A = 'k1:' + Buffer.alloc(32, 1).toString('base64');
const KEY_B = 'k2:' + Buffer.alloc(32, 2).toString('base64');
const SECRET_32 = Buffer.alloc(32, 3).toString('base64');

function withSecrets(overrides: Record<string, string> = {}) {
  return {
    ...example,
    SECURITY_ENCRYPTION_KEYS: KEY_A,
    SECURITY_STATE_SECRET: SECRET_32,
    META_WEBHOOK_VERIFY_TOKEN: 'verify-token',
    ...overrides,
  };
}

function problemsOf(raw: Record<string, string>, strict = false) {
  const result = validateConfig(raw, { requireGeneratedSecrets: strict });
  return result.problems.map((problem) => `${problem.key}: ${problem.message}`);
}

function expectProblem(raw: Record<string, string>, key: string, pattern: RegExp, strict = false) {
  const problems = problemsOf(raw, strict);
  const match = problems.find((problem) => problem.startsWith(`${key}: `));
  expect(match, problems.join('\n')).toBeDefined();
  expect(match).toMatch(pattern);
}

describe('validateConfig', () => {
  it('accepts the example file (generated secrets empty) in non-strict mode', () => {
    const result = validateConfig(example);
    expect(result.problems).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.config?.APP_NAME).toBe('Mjolnir');
    expect(result.config?.SERVICES_API_PORT).toBe(3000);
    expect(result.config?.LOG_PRETTY).toBe(true);
  });

  it('requires the generated secrets in strict mode', () => {
    const problems = problemsOf(example, true);
    expect(problems).toContain(
      'SECURITY_ENCRYPTION_KEYS: is required; run ./script/reconfigure.sh to generate it',
    );
    expect(problems).toContain(
      'SECURITY_STATE_SECRET: is required; run ./script/reconfigure.sh to generate it',
    );
    expect(problemsOf(withSecrets(), true)).toEqual([]);
  });

  it('applies every default when only the required keys are set', () => {
    const required = CONFIG_KEYS.filter((key) => keyMeta(key).required && !keyMeta(key).generated);
    const empty = validateConfig({});
    expect(empty.problems.map((problem) => problem.key)).toEqual(required);
    const minimal = Object.fromEntries(required.map((key) => [key, example[key]!]));
    const result = validateConfig(minimal);
    expect(result.problems).toEqual([]);
    for (const key of CONFIG_KEYS) {
      if (key in minimal) continue;
      expect(result.config?.[key], key).toEqual(keyMeta(key).default);
    }
  });

  it('coerces booleans, integers and enums with readable messages', () => {
    expectProblem(withSecrets({ DB_SSL: 'yes' }), 'DB_SSL', /must be true or false \(got "yes"\)/);
    expectProblem(withSecrets({ DB_POOL_MAX: '10.5' }), 'DB_POOL_MAX', /must be an integer/);
    expectProblem(withSecrets({ DB_POOL_MAX: '0' }), 'DB_POOL_MAX', /must be at least 1/);
    expectProblem(withSecrets({ SMTP_PORT: '70000' }), 'SMTP_PORT', /must be at most 65535/);
    expectProblem(
      withSecrets({ TENANCY_MODE: 'dual' }),
      'TENANCY_MODE',
      /must be one of: single, multi/,
    );
    // An empty value means "use the default" for every non-required key.
    const result = validateConfig(
      withSecrets({ DB_SSL: '', DB_POOL_MAX: '', LOG_LEVEL: '', APP_NAME: '' }),
    );
    expect(result.problems).toEqual([]);
    expect(result.config?.DB_SSL).toBe(false);
    expect(result.config?.DB_POOL_MAX).toBe(10);
    expect(result.config?.LOG_LEVEL).toBe('info');
    expect(result.config?.APP_NAME).toBe('Mjolnir');
  });

  it('reports required keys and unknown keys', () => {
    expectProblem(withSecrets({ APP_URL: '' }), 'APP_URL', /^APP_URL: is required$/);
    expectProblem(withSecrets({ DB_URL: '' }), 'DB_URL', /^DB_URL: is required$/);
    const result = validateConfig(withSecrets({ NOT_A_KEY: '1' }));
    expect(result.warnings).toEqual([{ key: 'NOT_A_KEY', message: 'unknown key, ignored' }]);
  });

  it('never echoes the value of a secret key', () => {
    const problems = problemsOf(withSecrets({ DB_URL: 'hunter2-not-a-url' }));
    expect(problems.join('\n')).not.toContain('hunter2');
    expect(problems.join('\n')).toContain('DB_URL: must be a connection URL');
  });

  it('validates only the keys of one consumer when `consumer` is set (partial .env files)', () => {
    const dbEnv = {
      DB_DRIVER: 'postgres',
      DB_URL: 'postgres://u:p@h:5432/db',
      SECURITY_ENCRYPTION_KEYS: KEY_A,
      SECURITY_ENCRYPTION_ACTIVE_KID: 'k1',
    };
    const result = validateConfig(dbEnv, { requireGeneratedSecrets: true, consumer: 'db' });
    expect(result.problems).toEqual([]);
    expect(result.config?.DB_URL).toBe('postgres://u:p@h:5432/db');
    expect(result.config?.TENANCY_MODE).toBe('single');
    // Out-of-scope required keys are silently defaulted, in-scope ones still fail.
    expect(result.config?.APP_URL).toBe(keyMeta('APP_URL').default);
    const { DB_URL: _omitted, ...missing } = dbEnv;
    expect(validateConfig(missing, { consumer: 'db' }).problems.map((p) => p.key)).toEqual([
      'DB_URL',
    ]);
    expect(
      validateConfig({ ...dbEnv, TENANCY_MODE: 'nope' }, { consumer: 'db' }).problems,
    ).toHaveLength(1);
  });

  it('collects every problem instead of stopping at the first one', () => {
    const problems = problemsOf(withSecrets({ APP_URL: '', DB_SSL: 'x', SMTP_PORT: 'p' }));
    expect(problems).toHaveLength(3);
  });

  describe('cross-field rules', () => {
    it('META_ENABLED requires the Meta app keys', () => {
      const raw = withSecrets({ META_ENABLED: 'true', META_WEBHOOK_VERIFY_TOKEN: '' });
      expectProblem(raw, 'META_APP_ID', /is required when META_ENABLED=true/);
      expectProblem(raw, 'META_APP_SECRET', /is required when META_ENABLED=true/);
      expectProblem(raw, 'META_LOGIN_CONFIG_ID', /is required when META_ENABLED=true/);
      expectProblem(raw, 'META_WEBHOOK_VERIFY_TOKEN', /is required when META_ENABLED=true/);
      expect(
        problemsOf(
          withSecrets({
            META_ENABLED: 'true',
            META_APP_ID: '1',
            META_APP_SECRET: 's',
            META_LOGIN_CONFIG_ID: 'c',
          }),
        ),
      ).toEqual([]);
    });

    it('APP_URL and APP_API_URL must be http(s) URLs', () => {
      expectProblem(withSecrets({ APP_URL: 'ftp://x' }), 'APP_URL', /http\(s\) URL/);
      expectProblem(withSecrets({ APP_API_URL: 'localhost:3000' }), 'APP_API_URL', /valid URL/);
    });

    it('APP_DEFAULT_LOCALE must be supported', () => {
      expectProblem(
        withSecrets({ APP_DEFAULT_LOCALE: 'fr' }),
        'APP_DEFAULT_LOCALE',
        /must be listed in APP_SUPPORTED_LOCALES/,
      );
      expectProblem(
        withSecrets({ APP_SUPPORTED_LOCALES: 'en,x_y' }),
        'APP_SUPPORTED_LOCALES',
        /invalid locale "x_y"/,
      );
    });

    it('APP_BASE_DOMAIN must be a hostname; multi mode without DB_ADMIN_URL warns', () => {
      expectProblem(withSecrets({ APP_BASE_DOMAIN: 'not a host' }), 'APP_BASE_DOMAIN', /hostname/);
      // An empty APP_BASE_DOMAIN falls back to "localhost", so subdomain resolution always has one.
      const both = validateConfig(
        withSecrets({ TENANCY_MODE: 'multi', TENANCY_RESOLUTION: 'both', APP_BASE_DOMAIN: '' }),
      );
      expect(both.problems).toEqual([]);
      expect(both.config?.APP_BASE_DOMAIN).toBe('localhost');
      const result = validateConfig(withSecrets({ TENANCY_MODE: 'multi' }));
      expect(result.problems).toEqual([]);
      expect(result.warnings.map((w) => w.key)).toEqual(['DB_ADMIN_URL']);
    });

    it('DSN schemes must match DB_DRIVER', () => {
      expectProblem(
        withSecrets({ DB_DRIVER: 'mariadb' }),
        'DB_URL',
        /must use a mariadb or mysql scheme/,
      );
      expect(
        problemsOf(withSecrets({ DB_DRIVER: 'mariadb', DB_URL: 'mysql://u:p@h:3306/db' })),
      ).toEqual([]);
      expectProblem(
        withSecrets({ DB_ADMIN_URL: 'mysql://u:p@h/x' }),
        'DB_ADMIN_URL',
        /postgres or postgresql/,
      );
      expectProblem(
        withSecrets({ DB_READONLY_URL: 'postgres://h' }),
        'DB_READONLY_URL',
        /connection URL/,
      );
      expectProblem(
        withSecrets({ DB_POOL_MIN: '20' }),
        'DB_POOL_MIN',
        /must not exceed DB_POOL_MAX/,
      );
    });

    it('REDIS_REQUIRED needs REDIS_URL with a redis scheme', () => {
      expectProblem(
        withSecrets({ REDIS_REQUIRED: 'true' }),
        'REDIS_URL',
        /required when REDIS_REQUIRED=true/,
      );
      expectProblem(
        withSecrets({ REDIS_URL: 'http://h:6379' }),
        'REDIS_URL',
        /redis:\/\/ or rediss:\/\//,
      );
      expect(
        problemsOf(withSecrets({ REDIS_REQUIRED: 'true', REDIS_URL: 'redis://h:6379' })),
      ).toEqual([]);
    });

    it('the s3 storage driver requires its keys', () => {
      const s3 = withSecrets({ STORAGE_DRIVER: 's3' });
      for (const key of ['STORAGE_S3_BUCKET', 'STORAGE_S3_ACCESS_KEY', 'STORAGE_S3_SECRET_KEY']) {
        expectProblem(s3, key, /required when STORAGE_DRIVER=s3/);
      }
    });

    it('SMTP password needs a user; sender must be an email', () => {
      expectProblem(
        withSecrets({ SMTP_PASSWORD: 'x' }),
        'SMTP_USER',
        /required when SMTP_PASSWORD is set/,
      );
      expectProblem(withSecrets({ SMTP_FROM_EMAIL: 'nope' }), 'SMTP_FROM_EMAIL', /email address/);
    });

    it('translation providers require their keys', () => {
      expectProblem(
        withSecrets({ TRANSLATION_DEFAULT_PROVIDER: 'deepl' }),
        'TRANSLATION_DEEPL_API_KEY',
        /required when/,
      );
      expect(
        problemsOf(
          withSecrets({
            TRANSLATION_DEFAULT_PROVIDER: 'libretranslate',
            TRANSLATION_LIBRETRANSLATE_URL: '',
          }),
        ),
      ).toEqual([]);
      const llm = withSecrets({ TRANSLATION_DEFAULT_PROVIDER: 'llm' });
      for (const key of [
        'TRANSLATION_LLM_BASE_URL',
        'TRANSLATION_LLM_API_KEY',
        'TRANSLATION_LLM_MODEL',
      ]) {
        expectProblem(llm, key, /required when TRANSLATION_DEFAULT_PROVIDER=llm/);
      }
    });

    it('AI keys depend on the driver', () => {
      expectProblem(
        withSecrets({ AI_ENABLED: 'true' }),
        'AI_DRIVER',
        /openai-compatible or anthropic/,
      );
      const openai = withSecrets({ AI_ENABLED: 'true', AI_DRIVER: 'openai-compatible' });
      expectProblem(openai, 'AI_BASE_URL', /required when AI_DRIVER=openai-compatible/);
      expectProblem(openai, 'AI_CHAT_MODEL', /required when AI_DRIVER=openai-compatible/);
      expectProblem(
        withSecrets({ AI_DRIVER: 'anthropic' }),
        'AI_API_KEY',
        /required when AI_DRIVER=anthropic/,
      );
      expect(
        problemsOf(
          withSecrets({
            AI_ENABLED: 'true',
            AI_DRIVER: 'anthropic',
            AI_API_KEY: 'k',
            AI_CHAT_MODEL: 'm',
          }),
        ),
      ).toEqual([]);
    });

    it('encryption keys are kid:base64(32) and the active kid must exist', () => {
      expectProblem(
        withSecrets({ SECURITY_ENCRYPTION_KEYS: 'k1:short' }),
        'SECURITY_ENCRYPTION_KEYS',
        /kid:base64\(32 bytes\)/,
      );
      expectProblem(
        withSecrets({ SECURITY_ENCRYPTION_KEYS: `${KEY_A},${KEY_A}` }),
        'SECURITY_ENCRYPTION_KEYS',
        /unique key ids/,
      );
      expectProblem(
        withSecrets({ SECURITY_ENCRYPTION_KEYS: KEY_B }),
        'SECURITY_ENCRYPTION_ACTIVE_KID',
        /must be one of the key ids in SECURITY_ENCRYPTION_KEYS \(k2\)/,
      );
      expect(
        problemsOf(
          withSecrets({
            SECURITY_ENCRYPTION_KEYS: `${KEY_A},${KEY_B}`,
            SECURITY_ENCRYPTION_ACTIVE_KID: 'k2',
          }),
        ),
      ).toEqual([]);
      expectProblem(
        withSecrets({ SECURITY_STATE_SECRET: 'abc' }),
        'SECURITY_STATE_SECRET',
        /base64 of 32 bytes/,
      );
    });

    it('trust proxy accepts booleans and CIDR lists', () => {
      expect(
        problemsOf(withSecrets({ SECURITY_TRUST_PROXY: '127.0.0.1,10.0.0.0/8,::1,fd00::/8' })),
      ).toEqual([]);
      expectProblem(
        withSecrets({ SECURITY_TRUST_PROXY: 'yes' }),
        'SECURITY_TRUST_PROXY',
        /true, false or a comma-separated list/,
      );
      expectProblem(
        withSecrets({ SECURITY_TRUST_PROXY: '300.1.1.1' }),
        'SECURITY_TRUST_PROXY',
        /true, false or/,
      );
    });

    it('CORS extra origins must be origins', () => {
      expectProblem(
        withSecrets({ SECURITY_CORS_EXTRA_ORIGINS: 'https://a.example/path' }),
        'SECURITY_CORS_EXTRA_ORIGINS',
        /invalid origin/,
      );
      expect(
        problemsOf(
          withSecrets({ SECURITY_CORS_EXTRA_ORIGINS: 'https://a.example, http://b:8080' }),
        ),
      ).toEqual([]);
    });

    it('API and panel ports must differ', () => {
      expectProblem(
        withSecrets({ SERVICES_PANEL_PORT: '3000' }),
        'SERVICES_PANEL_PORT',
        /must differ from SERVICES_API_PORT/,
      );
    });
  });
});

describe('checkSemantic', () => {
  it('validates hostnames, labels, paths, time zones and identifiers', () => {
    expect(checkSemantic('hostname', 'localhost')).toBeUndefined();
    expect(checkSemantic('hostname', '0.0.0.0')).toBeUndefined();
    expect(checkSemantic('hostname', '::1')).toBeUndefined();
    expect(checkSemantic('hostname', 'bad_host')).toMatch(/hostname/);
    expect(checkSemantic('label', 'admin')).toBeUndefined();
    expect(checkSemantic('label', 'Admin Panel')).toMatch(/DNS label/);
    expect(checkSemantic('path', '/site')).toBeUndefined();
    expect(checkSemantic('path', 'site')).toMatch(/absolute path/);
    expect(checkSemantic('path', '/site/')).toMatch(/end with a slash/);
    expect(checkSemantic('timezone', 'Europe/Madrid')).toBeUndefined();
    expect(checkSemantic('timezone', 'Mars/Olympus')).toMatch(/IANA/);
    expect(checkSemantic('identifier', 'mj_t_')).toBeUndefined();
    expect(checkSemantic('identifier', 'mj-t')).toMatch(/letters, digits and underscores/);
    expect(checkSemantic('graph-version', 'v23.0')).toBeUndefined();
    expect(checkSemantic('graph-version', '23')).toMatch(/v23.0/);
  });
});

describe('ConfigError', () => {
  it('lists every problem in its message', () => {
    const error = new ConfigError([
      { key: 'A', message: 'is required' },
      { key: 'B', message: 'must be an integer' },
    ]);
    expect(error.message).toBe(
      'invalid configuration (2 problems):\n  - A: is required\n  - B: must be an integer',
    );
  });
});
