import { describe, expect, it } from 'vitest';

import { diffSnapshots } from '../src/features/audit/diff';

describe('diffSnapshots', () => {
  it('flattens nested snapshots into one row per leaf and classifies each', () => {
    const rows = diffSnapshots(
      { name: 'Ada', roles: ['admin'], profile: { locale: 'en', tz: 'UTC' } },
      { name: 'Ada L.', roles: ['admin', 'viewer'], profile: { locale: 'en' }, active: true },
    );
    expect(rows).toEqual([
      { path: 'active', before: undefined, after: 'true', kind: 'added' },
      { path: 'name', before: '"Ada"', after: '"Ada L."', kind: 'changed' },
      { path: 'profile.locale', before: '"en"', after: '"en"', kind: 'same' },
      { path: 'profile.tz', before: '"UTC"', after: undefined, kind: 'removed' },
      { path: 'roles[0]', before: '"admin"', after: '"admin"', kind: 'same' },
      { path: 'roles[1]', before: undefined, after: '"viewer"', kind: 'added' },
    ]);
  });

  it('handles missing snapshots and scalar payloads', () => {
    expect(diffSnapshots(null, null)).toEqual([]);
    expect(diffSnapshots(null, { ok: true })).toEqual([
      { path: 'ok', before: undefined, after: 'true', kind: 'added' },
    ]);
    expect(diffSnapshots('a', 'b')).toEqual([
      { path: '$', before: '"a"', after: '"b"', kind: 'changed' },
    ]);
    expect(diffSnapshots({ list: [] }, { list: [] })).toEqual([
      { path: 'list', before: '[]', after: '[]', kind: 'same' },
    ]);
  });
});
