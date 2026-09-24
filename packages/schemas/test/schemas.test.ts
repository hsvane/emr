import { Value } from '@sinclair/typebox/value';
import { describe, expect, it } from 'vitest';

import {
  allSettings,
  isPermission,
  Paginated,
  PERMISSIONS,
  PLATFORM_PERMISSIONS,
  SEEDED_ROLES,
  TENANT_PERMISSIONS,
  User,
} from '../src/index.js';

describe('permission catalog (§9.7)', () => {
  it('lists the 29 permissions of the spec without duplicates', () => {
    expect(PERMISSIONS).toHaveLength(29);
    expect(new Set(PERMISSIONS).size).toBe(PERMISSIONS.length);
    expect(isPermission('users.read')).toBe(true);
    expect(isPermission('users.delete')).toBe(false);
  });

  it('splits platform permissions from tenant ones', () => {
    expect(PLATFORM_PERMISSIONS.every((p) => p.startsWith('platform.'))).toBe(true);
    expect(TENANT_PERMISSIONS.some((p) => p.startsWith('platform.'))).toBe(false);
    expect(PLATFORM_PERMISSIONS.length + TENANT_PERMISSIONS.length).toBe(PERMISSIONS.length);
  });

  it('seeds owner with every tenant permission and platform_admin with every platform one', () => {
    const byKey = new Map(SEEDED_ROLES.map((role) => [role.key, role]));
    expect(byKey.get('owner')?.permissions).toEqual(TENANT_PERMISSIONS);
    expect(byKey.get('platform_admin')?.permissions).toEqual(PLATFORM_PERMISSIONS);
    expect(byKey.get('platform_admin')?.systemOnly).toBe(true);
    for (const key of ['jobs.manage', 'ai.use', 'ai.manage']) {
      expect(byKey.get('admin')?.permissions).toContain(key);
      expect(byKey.get('member')?.permissions).not.toContain(key);
      expect(byKey.get('viewer')?.permissions).not.toContain(key);
    }
    for (const role of SEEDED_ROLES) {
      expect(role.permissions.every(isPermission)).toBe(true);
      expect(new Set(role.permissions).size).toBe(role.permissions.length);
    }
  });
});

describe('settings registry (§11.4)', () => {
  it('declares the day-one keys with defaults that satisfy their own schema', () => {
    const keys = allSettings().map((setting) => setting.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        'general.name',
        'general.default_locale',
        'general.timezone',
        'security.mfa_policy',
        'email.smtp.host',
        'email.smtp.password',
        'files.max_upload_mb',
        'audit.retention_days',
        'translation.provider_credentials',
        'inbox.auto_assign',
        'publishing.default_timezone',
      ]),
    );
    expect(new Set(keys).size).toBe(keys.length);
    for (const setting of allSettings()) {
      expect(Value.Check(setting.schema, setting.default), setting.key).toBe(true);
      expect(isPermission(setting.permission)).toBe(true);
    }
    expect(
      allSettings()
        .filter((s) => s.secret)
        .map((s) => s.key),
    ).toEqual([
      'email.smtp.password',
      'translation.provider_credentials',
      'platform.storage.s3_secret_key',
      'platform.smtp.password',
      'platform.meta.app_secret',
      'platform.meta.webhook_verify_token',
      'platform.translation.libretranslate_api_key',
      'platform.translation.deepl_api_key',
      'platform.translation.llm_api_key',
      'platform.ai.api_key',
      'platform.ai.speech_api_key',
      'ai.provider_credentials',
      'ai.speech_credentials',
    ]);
  });
});

describe('DTOs and pagination', () => {
  it('builds a paginated envelope around a DTO', () => {
    const page = Paginated(User);
    expect(Value.Check(page, { items: [], nextCursor: null })).toBe(true);
    expect(Value.Check(page, { items: [{ id: 'x' }], nextCursor: null })).toBe(false);
  });
});
