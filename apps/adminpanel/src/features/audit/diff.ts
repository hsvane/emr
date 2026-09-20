/**
 * Flattens the `before` and `after` snapshots of an audit entry into one row per leaf path, so
 * the viewer can show what changed without knowing the shape of any entity.
 */
export type DiffKind = 'added' | 'removed' | 'changed' | 'same';

export interface DiffRow {
  path: string;
  before: string | undefined;
  after: string | undefined;
  kind: DiffKind;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function flatten(value: unknown, prefix: string, into: Map<string, string>): void {
  if (isRecord(value)) {
    const keys = Object.keys(value);
    if (keys.length === 0) into.set(prefix || '$', '{}');
    for (const key of keys) flatten(value[key], prefix ? `${prefix}.${key}` : key, into);
    return;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) into.set(prefix || '$', '[]');
    value.forEach((item, index) => flatten(item, `${prefix}[${index}]`, into));
    return;
  }
  into.set(prefix || '$', value === undefined ? 'undefined' : JSON.stringify(value));
}

export function diffSnapshots(before: unknown, after: unknown): DiffRow[] {
  const left = new Map<string, string>();
  const right = new Map<string, string>();
  if (before !== null && before !== undefined) flatten(before, '', left);
  if (after !== null && after !== undefined) flatten(after, '', right);
  const paths = [...new Set([...left.keys(), ...right.keys()])].sort();
  return paths.map((path) => {
    const b = left.get(path);
    const a = right.get(path);
    const kind: DiffKind =
      b === undefined ? 'added' : a === undefined ? 'removed' : a === b ? 'same' : 'changed';
    return { path, before: b, after: a, kind };
  });
}
